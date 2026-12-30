import type { NewsImage, NewsItem, Prisma } from "@prisma/client";
import type { NewsItemResponse } from "../../types";

const legacySummary = ({ content, title }: NewsItem) => {
  const text =
    content
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => !/^\*\*(?:(?!\*\*).)+\*\*$/.test(line))
      .map((line) =>
        line
          .replace(/^-\s+/, "")
          .replaceAll("**", "")
          .replace(/`([^`]+)`/g, "$1")
          .trim()
      )
      .find(Boolean) || title;
  const chars = Array.from(text);
  return chars.length > 220 ? chars.slice(0, 219).join("").trimEnd() + "…" : text;
};

export const readBoundary = async (tx: Prisma.TransactionClient, userId: string) => {
  const status = await tx.newsReadStatus.findUnique({ where: { userId } });
  return status?.lastReadAt;
};

export const unreadFilter = (userId: string, lastReadAt?: Date): Prisma.NewsItemWhereInput => ({
  ...(lastReadAt && { publishedAt: { gt: lastReadAt } }),
  reads: { none: { userId } },
});

export const serialize = (
  item: NewsItem & { images: NewsImage[]; reads: { userId: string }[] },
  lastReadAt?: Date
): NewsItemResponse => {
  const { id, title, content, version, videoFile, publishedAt, createdAt } = item;
  const cover = item.images.find((image) => image.position === 0);
  return {
    id,
    title,
    content,
    version,
    videoFile,
    summary: item.summary ?? legacySummary(item),
    publishedAt: publishedAt.toISOString(),
    createdAt: createdAt.toISOString(),
    unread: (!lastReadAt || publishedAt > lastReadAt) && !item.reads.length,
    ...(cover && { cover: { file: cover.file, alt: cover.alt } }),
  };
};
