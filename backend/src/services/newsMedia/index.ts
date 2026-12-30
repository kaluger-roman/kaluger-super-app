import { createHash } from "node:crypto";
import { prisma } from "../../lib/prisma";
import { NewsInputError, isNewsImageFile, isNewsVideoFile } from "../../utils";
import { openMedia } from "./openMedia";

export const inspectNewsMedia = async (file: string) => {
  try {
    const { handle, path } = await openMedia(file, true);
    try {
      const hash = createHash("sha256");
      for await (const chunk of handle.createReadStream({ start: 0, autoClose: false }))
        hash.update(chunk);
      return { path, digest: hash.digest("hex") };
    } finally {
      await handle.close();
    }
  } catch {
    throw new NewsInputError(
      (isNewsVideoFile(file) ? "Видеофайл отсутствует" : "Изображение отсутствует") +
        " или имеет неверный формат: " +
        file
    );
  }
};

export const openPublishedMedia = async (file: string, kind: "image" | "video") => {
  const attached =
    kind === "video"
      ? isNewsVideoFile(file) &&
        (await prisma.newsItem.findFirst({ where: { videoFile: file }, select: { id: true } }))
      : isNewsImageFile(file) &&
        (await prisma.newsImage.findFirst({ where: { file }, select: { newsId: true } }));
  return attached ? openMedia(file).catch(() => null) : null;
};

export { verifyNewsPlayback } from "./verifyPlayback";
