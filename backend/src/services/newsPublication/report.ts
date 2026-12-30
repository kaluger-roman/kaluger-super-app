import { NewsInputError } from "../../utils";
import { NewsDeliveryStatus } from "@prisma/client";
import { prisma } from "../../lib/prisma";

export const exportArticle = async (id: string) => {
  const { version, title, summary, content, videoFile, publishedAt, images } =
    await prisma.$transaction(
      (tx) =>
        tx.newsItem.findUniqueOrThrow({
          where: { id },
          include: { images: { orderBy: { position: "asc" } } },
        }),
      { isolationLevel: "RepeatableRead" }
    );
  const cover = images.find((image) => image.position === 0);
  const illustrations = images
    .filter((image) => image.position > 0)
    .map(({ file, alt, caption, afterBlock }) => ({ file, alt, caption, afterBlock }));
  return {
    id,
    version,
    title,
    content,
    publishedAt: publishedAt.toISOString(),
    ...(summary && { summary }),
    ...(videoFile && { videoFile }),
    ...(cover && { cover: { file: cover.file, alt: cover.alt } }),
    ...(illustrations.length && { illustrations }),
  };
};

export const publicationStatus = async (version: string) => {
  const item = await prisma.newsItem.findUnique({ where: { version } });
  if (!item) throw new NewsInputError("Опубликованная версия не найдена");
  const { id, publishedAt, pushSkipReason } = item;
  const groups = await prisma.newsDelivery.groupBy({
    by: ["status", "reason"],
    where: { newsId: id },
    _count: true,
    _min: { nextAttemptAt: true },
  });
  const counts = Object.fromEntries(Object.values(NewsDeliveryStatus).map((status) => [status, 0]));
  const reasons: Record<string, number> = {};
  let nextAttemptAt: Date | null = null;
  let audience = 0;
  for (const { status, reason, _count, _min } of groups) {
    counts[status] += _count;
    audience += _count;
    if (reason) reasons[reason] = (reasons[reason] ?? 0) + _count;
    if (_min.nextAttemptAt && (!nextAttemptAt || _min.nextAttemptAt < nextAttemptAt))
      nextAttemptAt = _min.nextAttemptAt;
  }
  return {
    version,
    url: "/news/" + id,
    publishedAt,
    pushSkipReason,
    audience,
    counts,
    reasons,
    nextAttemptAt,
  };
};
