import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspectNewsMedia } from "..";
import { openMedia } from "../openMedia";
import * as format from "../format";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAACXBIWXMAAAABAAAAAQBPJcTWAAAAGUlEQVR4nGNkYPjPQApgIUn1qIZRDUNKAwBsIAE94xryDgAAAABJRU5ErkJggg==",
  "base64"
);

const pngChunk = (name: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(name), data]);
  let crc = 0xffffffff;
  for (const byte of body) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([length, body, checksum]);
};

const webpChunk = (name: string, data: Buffer) => {
  const length = Buffer.alloc(4);
  length.writeUInt32LE(data.length);
  return Buffer.concat([Buffer.from(name), length, data, Buffer.alloc(data.length % 2)]);
};

const fixture = (name: string) =>
  readFileSync(join(__dirname, "../../../__tests__/fixtures", name));

describe("published news media structure", () => {
  let dir: string;
  const former = process.env.NEWS_VIDEO_DIR;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "news-media-format-"));
    process.env.NEWS_VIDEO_DIR = dir;
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    if (former === undefined) delete process.env.NEWS_VIDEO_DIR;
    else process.env.NEWS_VIDEO_DIR = former;
  });

  it("accepts PNG with large metadata before IDAT and rejects metadata masquerading as pixel data", async () => {
    const largeText = pngChunk("tEXt", Buffer.from("Comment\0" + "a".repeat(70000)));
    const valid = Buffer.concat([png.subarray(0, 33), largeText, png.subarray(33)]);
    writeFileSync(join(dir, "valid.png"), valid);
    expect(await inspectNewsMedia("valid.png")).toHaveProperty("digest");
    const fake = Buffer.concat([
      png.subarray(0, 33),
      pngChunk("tEXt", Buffer.from("Comment\0IDAT")),
      png.subarray(-12),
    ]);
    writeFileSync(join(dir, "fake.png"), fake);
    await expect(inspectNewsMedia("fake.png")).rejects.toThrow("Изображение отсутствует");
    const corruptData = Buffer.concat([
      png.subarray(0, 33),
      pngChunk("IDAT", Buffer.from("not a compressed image")),
      png.subarray(-12),
    ]);
    writeFileSync(join(dir, "corrupt.png"), corruptData);
    await expect(inspectNewsMedia("corrupt.png")).rejects.toThrow("Изображение отсутствует");
    const damaged = Buffer.from(valid);
    damaged[50] ^= 1;
    writeFileSync(join(dir, "damaged.png"), damaged);
    await expect(inspectNewsMedia("damaged.png")).rejects.toThrow("Изображение отсутствует");
  });

  it("reuses structural validation for concurrent requests and rejects a replaced PNG", async () => {
    const path = join(dir, "published.png");
    writeFileSync(path, png);
    const validate = jest.spyOn(format, "validMediaFormat");
    try {
      const media = await Promise.all([openMedia("published.png"), openMedia("published.png")]);
      await Promise.all(media.map(({ handle }) => handle.close()));
      expect(validate).toHaveBeenCalledTimes(1);

      const damaged = Buffer.from(png);
      damaged[50] ^= 1;
      rmSync(path);
      writeFileSync(path, damaged);
      await expect(openMedia("published.png")).rejects.toThrow("Неверный формат");
      expect(validate).toHaveBeenCalledTimes(2);
    } finally {
      validate.mockRestore();
    }
  });

  it("accepts JPEG whose scan begins after large legal APP segments", async () => {
    const original = fixture("article.jpg");
    const app = Buffer.alloc(35004);
    app[0] = 0xff;
    app[1] = 0xe2;
    app.writeUInt16BE(app.length - 2, 2);
    const jpeg = Buffer.concat([original.subarray(0, 2), app, app, original.subarray(2)]);
    writeFileSync(join(dir, "metadata.jpg"), jpeg);
    expect(await inspectNewsMedia("metadata.jpg")).toHaveProperty("digest");
  });

  it("requires a WebP image chunk and accepts the actual WebP fixture", async () => {
    writeFileSync(join(dir, "real.webp"), fixture("article.webp"));
    expect(await inspectNewsMedia("real.webp")).toHaveProperty("digest");
    const contents = Buffer.concat([
      Buffer.from("WEBP"),
      webpChunk("VP8X", Buffer.alloc(10)),
      webpChunk("EXIF", Buffer.from("example")),
    ]);
    const length = Buffer.alloc(4);
    length.writeUInt32LE(contents.length);
    writeFileSync(join(dir, "fake.webp"), Buffer.concat([Buffer.from("RIFF"), length, contents]));
    await expect(inspectNewsMedia("fake.webp")).rejects.toThrow("Изображение отсутствует");
  });

  it("walks actual MP4 track boxes beyond large free metadata and rejects marker-only metadata", async () => {
    const original = fixture("video.mp4");
    const moov = original.indexOf("moov") - 4;
    const moovSize = original.readUInt32BE(moov);
    const free = Buffer.alloc(1_100_000);
    free.writeUInt32BE(free.length);
    free.write("free", 4);
    // The sample's chunk offsets refer to mdat after moov; shift those references as well.
    const stco = original.indexOf("stco");
    const count = original.readUInt32BE(stco + 8);
    for (let index = 0; index < count; index++) {
      const position = stco + 12 + index * 4;
      original.writeUInt32BE(original.readUInt32BE(position) + free.length, position);
    }
    original.writeUInt32BE(moovSize + free.length, moov);
    const extended = Buffer.concat([
      original.subarray(0, moov + 8),
      free,
      original.subarray(moov + 8),
    ]);
    writeFileSync(join(dir, "metadata.mp4"), extended);
    expect(await inspectNewsMedia("metadata.mp4")).toHaveProperty("digest");
    const fakeBox = (type: string, data: Buffer) => {
      const header = Buffer.alloc(8);
      header.writeUInt32BE(data.length + 8);
      header.write(type, 4);
      return Buffer.concat([header, data]);
    };
    const fakeMovie = fakeBox("moov", fakeBox("free", Buffer.from("mvhd trak vide ".repeat(4))));
    const fake = Buffer.concat([
      original.subarray(0, moov),
      fakeMovie,
      fakeBox("mdat", Buffer.from("data")),
    ]);
    writeFileSync(join(dir, "fake.mp4"), fake);
    await expect(inspectNewsMedia("fake.mp4")).rejects.toThrow("Видеофайл отсутствует");
  });

  it("rejects a new MP4 attachment whose sample description uses a different video codec", async () => {
    const video = fixture("video.mp4");
    const description = video.indexOf("avc1", video.indexOf("stsd"));
    expect(description).toBeGreaterThan(0);
    video.write("mp4v", description);
    writeFileSync(join(dir, "unsupported.mp4"), video);
    await expect(inspectNewsMedia("unsupported.mp4")).rejects.toThrow("Видеофайл отсутствует");
  });
});
