import { prisma } from "../../lib/prisma";
import { isNewsVideoFile, NewsInputError } from "../../utils";
import { validateVersion } from "../newsEditorial";
import { inspectNewsMedia } from "../newsMedia";

// A specific, reviewed attachment updates only the selected published article.
export const attachNewsVideo = async (
  versionValue: unknown,
  file: unknown,
  expectedDigest: unknown
) => {
  const version = validateVersion(versionValue);
  if (!isNewsVideoFile(file)) throw new NewsInputError("Недопустимое имя MP4");
  const { digest } = await inspectNewsMedia(file);
  if (expectedDigest !== digest) throw new NewsInputError("Видеофайл изменился после проверки");
  const article = await prisma.newsItem.findUnique({
    where: { version },
    select: { id: true, videoFile: true },
  });
  if (!article) throw new NewsInputError("Новость этой версии не найдена");
  if (article.videoFile === file) return article.id;
  const { count } = await prisma.newsItem.updateMany({
    where: { id: article.id, videoFile: article.videoFile },
    data: { videoFile: file },
  });
  if (!count) throw new NewsInputError("Вложение новости изменилось, проверьте текущий материал");
  return article.id;
};
