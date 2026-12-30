import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { isNewsVideoFile, NewsInputError } from "../../utils";
import { openMedia } from "./openMedia";

const run = promisify(execFile);

// The local editorial preview checks actual decoding. The future publication verifies the
// exact reviewed bytes again, and the server only needs structural validation for serving.
export const verifyNewsPlayback = async (file: string) => {
  const { path, handle } = await openMedia(file);
  await handle.close();
  try {
    if (isNewsVideoFile(file)) {
      const { stdout } = await run(
        "ffprobe",
        ["-v", "error", "-show_entries", "stream=codec_type,codec_name", "-of", "json", path],
        { maxBuffer: 64 * 1024 }
      );
      const { streams } = JSON.parse(String(stdout)) as {
        streams?: { codec_type?: string; codec_name?: string }[];
      };
      if (
        !streams?.some((stream) => stream.codec_type === "video") ||
        streams.some(
          (stream) =>
            (stream.codec_type === "video" && stream.codec_name !== "h264") ||
            (stream.codec_type === "audio" && stream.codec_name !== "aac")
        )
      )
        throw new NewsInputError("Для демонстрации используйте MP4 с H.264 и AAC, если есть звук");
    }
    await run(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-xerror",
        "-i",
        path,
        "-map",
        "0:v:0",
        "-map",
        "0:a?",
        "-f",
        "null",
        "-",
      ],
      { maxBuffer: 64 * 1024 }
    );
  } catch (error) {
    if (error instanceof NewsInputError) throw error;
    if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT")
      throw new NewsInputError("Для проверки воспроизведения установите FFmpeg");
    throw new NewsInputError("Не удалось воспроизвести вложение: " + file);
  }
};
