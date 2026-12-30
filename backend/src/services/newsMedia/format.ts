import type { FileHandle } from "node:fs/promises";
import { Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createInflate } from "node:zlib";
import { NewsInputError } from "../../utils";

const readAt = async (handle: FileHandle, start: number, length: number) => {
  const data = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const { bytesRead } = await handle.read(data, offset, length - offset, start + offset);
    if (!bytesRead) throw new NewsInputError("Повреждённое вложение");
    offset += bytesRead;
  }
  return data;
};

// Read actual box boundaries and inspect the track hierarchy without reading video samples.
const readBoxes = async (handle: FileHandle, start: number, end: number) => {
  const boxes: { type: string; start: number; end: number }[] = [];
  let offset = start;
  while (offset + 8 <= end) {
    const header = await readAt(handle, offset, 8);
    const type = header.toString("latin1", 4);
    let length = header.readUInt32BE(0);
    const prefix = length === 1 ? 16 : 8;
    if (length === 1) length = Number((await readAt(handle, offset + 8, 8)).readBigUInt64BE());
    if (!length) length = end - offset;
    if (!Number.isSafeInteger(length) || length < prefix || offset + length > end) return null;
    boxes.push({ type, start: offset + prefix, end: offset + length });
    offset += length;
  }
  return offset === end ? boxes : null;
};

const containsVideoTrack = async (
  handle: FileHandle,
  start: number,
  end: number,
  inspectContent: boolean
) => {
  const movie = await readBoxes(handle, start, end);
  if (!movie?.some(({ type }) => type === "mvhd")) return false;
  for (const track of movie.filter(({ type }) => type === "trak")) {
    const trackBoxes = await readBoxes(handle, track.start, track.end);
    const media = trackBoxes?.find(({ type }) => type === "mdia");
    if (!media || !trackBoxes?.some(({ type }) => type === "tkhd")) continue;
    const mediaBoxes = await readBoxes(handle, media.start, media.end);
    const handler = mediaBoxes?.find(({ type }) => type === "hdlr");
    const info = mediaBoxes?.find(({ type }) => type === "minf");
    if (
      !handler ||
      handler.end - handler.start < 12 ||
      !info ||
      (await readAt(handle, handler.start + 8, 4)).toString("latin1") !== "vide"
    )
      continue;
    const infoBoxes = await readBoxes(handle, info.start, info.end);
    const sampleTable = infoBoxes?.find(({ type }) => type === "stbl");
    if (!sampleTable) continue;
    const samples = await readBoxes(handle, sampleTable.start, sampleTable.end);
    const description = samples?.find(({ type }) => type === "stsd");
    if (!description || description.end - description.start < 8) continue;
    if (!inspectContent) return true;
    const entries = await readBoxes(handle, description.start + 8, description.end);
    if (entries?.length && entries.every(({ type }) => ["avc1", "avc3"].includes(type)))
      return true;
  }
  return false;
};

const validVideo = async (handle: FileHandle, size: number, inspectContent: boolean) => {
  const boxes = await readBoxes(handle, 0, size);
  if (
    !boxes ||
    boxes[0]?.type !== "ftyp" ||
    boxes[0].end - boxes[0].start < 8 ||
    !boxes.some((box) => box.type === "mdat" && box.end > box.start)
  )
    return false;
  for (const movie of boxes.filter(({ type }) => type === "moov")) {
    if (await containsVideoTrack(handle, movie.start, movie.end, inspectContent)) return true;
  }
  return false;
};

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

const crc32At = async (handle: FileHandle, start: number, length: number) => {
  let crc = 0xffffffff;
  for (let offset = 0; offset < length;) {
    const bytes = await readAt(handle, start + offset, Math.min(length - offset, 65536));
    for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    offset += bytes.length;
  }
  return (crc ^ 0xffffffff) >>> 0;
};

type PngRegion = { start: number; length: number };
type PngPass = { rows: number; bytesPerRow: number };

const pngPasses = (header: Buffer): PngPass[] | null => {
  const width = header.readUInt32BE(0),
    height = header.readUInt32BE(4);
  const depth = header[8],
    color = header[9],
    interlaced = header[12];
  const formats: Record<number, { channels: number; depths: number[] }> = {
    0: { channels: 1, depths: [1, 2, 4, 8, 16] },
    2: { channels: 3, depths: [8, 16] },
    3: { channels: 1, depths: [1, 2, 4, 8] },
    4: { channels: 2, depths: [8, 16] },
    6: { channels: 4, depths: [8, 16] },
  };
  const format = formats[color];
  if (
    !width ||
    !height ||
    !format?.depths.includes(depth) ||
    header[10] ||
    header[11] ||
    interlaced > 1
  )
    return null;
  const geometry = interlaced
    ? [
        [0, 0, 8, 8],
        [4, 0, 8, 8],
        [0, 4, 4, 8],
        [2, 0, 4, 4],
        [0, 2, 2, 4],
        [1, 0, 2, 2],
        [0, 1, 1, 2],
      ]
    : [[0, 0, 1, 1]];
  const passes = geometry
    .map(([x, y, dx, dy]) => ({
      rows: Math.max(0, Math.ceil((height - y) / dy)),
      bytesPerRow:
        1 + Math.ceil((Math.max(0, Math.ceil((width - x) / dx)) * format.channels * depth) / 8),
    }))
    .filter((pass) => pass.rows > 0 && pass.bytesPerRow > 1);
  return Number.isSafeInteger(
    passes.reduce((total, pass) => total + pass.rows * pass.bytesPerRow, 0)
  )
    ? passes
    : null;
};

const pngCompressedData = async function* (handle: FileHandle, regions: PngRegion[]) {
  for (const { start, length } of regions) {
    for (let offset = 0; offset < length;) {
      const bytes = await readAt(handle, start + offset, Math.min(65536, length - offset));
      yield bytes;
      offset += bytes.length;
    }
  }
};

// Verify the zlib stream and each scanline without allocating decoded image-sized buffers.
const validPngPixels = async (handle: FileHandle, regions: PngRegion[], passes: PngPass[]) => {
  let pass = 0;
  let remainingRows = passes[0]?.rows ?? 0;
  let remainingBytes = 0;
  const verifyRows = new Writable({
    write(chunk: Buffer, _encoding, done) {
      let offset = 0;
      while (offset < chunk.length) {
        if (!remainingBytes) {
          if (!remainingRows) {
            pass++;
            remainingRows = passes[pass]?.rows ?? 0;
          }
          if (!remainingRows || chunk[offset] > 4)
            return done(new NewsInputError("Повреждены данные PNG"));
          remainingBytes = passes[pass].bytesPerRow;
          remainingRows--;
        }
        const consumed = Math.min(remainingBytes, chunk.length - offset);
        remainingBytes -= consumed;
        offset += consumed;
      }
      done();
    },
  });
  try {
    await pipeline(Readable.from(pngCompressedData(handle, regions)), createInflate(), verifyRows);
  } catch {
    return false;
  }
  return pass === passes.length - 1 && remainingRows === 0 && remainingBytes === 0;
};

const validPng = async (handle: FileHandle, size: number, inspectContent: boolean) => {
  if ((await readAt(handle, 0, 8)).toString("hex") !== "89504e470d0a1a0a") return false;
  let offset = 8;
  let imageBytes = 0;
  let dataEnded = false;
  let passes: PngPass[] | null = null;
  const regions: PngRegion[] = [];
  while (offset + 12 <= size) {
    const header = await readAt(handle, offset, 8);
    const length = header.readUInt32BE(0);
    const chunk = header.toString("latin1", 4);
    const next = offset + length + 12;
    if (next > size || !/^[A-Za-z]{4}$/.test(chunk)) return false;
    if (offset === 8) {
      if (chunk !== "IHDR" || length !== 13) return false;
      passes = pngPasses(await readAt(handle, offset + 8, 13));
      if (!passes) return false;
    } else if (chunk === "IHDR") return false;
    const expectedCrc = (await readAt(handle, offset + 8 + length, 4)).readUInt32BE();
    if ((await crc32At(handle, offset + 4, length + 4)) !== expectedCrc) return false;
    if (chunk === "IDAT") {
      if (dataEnded) return false;
      imageBytes += length;
      if (length) regions.push({ start: offset + 8, length });
    } else if (imageBytes) dataEnded = true;
    if (chunk === "IEND")
      return (
        length === 0 &&
        imageBytes > 0 &&
        next === size &&
        !!passes &&
        (!inspectContent || (await validPngPixels(handle, regions, passes)))
      );
    offset = next;
  }
  return false;
};

const validJpeg = async (handle: FileHandle, size: number) => {
  if ((await readAt(handle, 0, 2)).readUInt16BE() !== 0xffd8) return false;
  if ((await readAt(handle, size - 2, 2)).readUInt16BE() !== 0xffd9) return false;
  let offset = 2;
  let frame = false;
  // Walk APP/COM and frame segments. Their length can legally exceed the first 64 KiB in total.
  while (offset + 4 <= size - 2) {
    const [prefix, marker] = await readAt(handle, offset, 2);
    if (prefix !== 0xff) return false;
    if (marker === 0xff) {
      offset++;
      continue;
    }
    if (marker === 0x01) {
      offset += 2;
      continue;
    }
    if (!marker || marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7))
      return false;
    const length = (await readAt(handle, offset + 2, 2)).readUInt16BE();
    const next = offset + 2 + length;
    if (length < 2 || next > size - 2) return false;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (length < 8) return false;
      const width = (await readAt(handle, offset + 7, 2)).readUInt16BE();
      if (!width) return false;
      frame = true;
    }
    if (marker === 0xda) return frame && length >= 6 && next < size - 2;
    offset = next;
  }
  return false;
};

const scanWebpChunks = async (
  handle: FileHandle,
  start: number,
  end: number,
  allowFrames: boolean
): Promise<boolean> => {
  let offset = start;
  let hasImage = false;
  while (offset + 8 <= end) {
    const header = await readAt(handle, offset, 8);
    const type = header.toString("latin1", 0, 4);
    const length = header.readUInt32LE(4);
    const dataStart = offset + 8;
    const next = dataStart + length + (length % 2);
    if (next > end) return false;
    if (type === "VP8 ") {
      if (length < 10 || (await readAt(handle, dataStart + 3, 3)).toString("hex") !== "9d012a")
        return false;
      hasImage = true;
    } else if (type === "VP8L") {
      if (length < 5 || (await readAt(handle, dataStart, 1))[0] !== 0x2f) return false;
      hasImage = true;
    } else if (type === "VP8X" && length !== 10) return false;
    else if (type === "ANMF") {
      if (
        !allowFrames ||
        length <= 16 ||
        !(await scanWebpChunks(handle, dataStart + 16, dataStart + length, false))
      )
        return false;
      hasImage = true;
    }
    offset = next;
  }
  return offset === end && hasImage;
};

const validWebp = async (handle: FileHandle, size: number) => {
  const head = await readAt(handle, 0, 12);
  return (
    head.toString("latin1", 0, 4) === "RIFF" &&
    head.readUInt32LE(4) === size - 8 &&
    head.toString("latin1", 8, 12) === "WEBP" &&
    (await scanWebpChunks(handle, 12, size, true))
  );
};

export const validMediaFormat = async (
  handle: FileHandle,
  size: number,
  type: string,
  inspectContent: boolean
) => {
  if (size < 32) return false;
  if (type === "video/mp4") return validVideo(handle, size, inspectContent);
  if (type === "image/png") return validPng(handle, size, inspectContent);
  if (type === "image/jpeg") return validJpeg(handle, size);
  return type === "image/webp" && validWebp(handle, size);
};
