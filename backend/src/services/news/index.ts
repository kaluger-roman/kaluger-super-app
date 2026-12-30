import { prisma } from "../../lib/prisma";
import { readBoundary, unreadFilter, serialize } from "./news.helpers";

export const listNews = (userId: string, requestedPage: number, limit: number) =>
  prisma.$transaction(
    async (tx) => {
      const lastReadAt = await readBoundary(tx, userId);
      const total = await tx.newsItem.count();
      const totalPages = Math.ceil(total / limit);
      const page = Math.max(1, Math.min(requestedPage, totalPages));
      const items = await tx.newsItem.findMany({
        orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
        include: {
          images: { where: { position: 0 } },
          reads: { where: { userId }, select: { userId: true } },
        },
      });
      const unreadCount = await tx.newsItem.count({ where: unreadFilter(userId, lastReadAt) });
      return {
        news: items.map((item) => serialize(item, lastReadAt)),
        pagination: { page, limit, total, totalPages },
        unreadCount,
      };
    },
    { isolationLevel: "RepeatableRead" }
  );

export const findArticle = (userId: string, id: string) =>
  prisma.$transaction(
    async (tx) => {
      const item = await tx.newsItem.findUnique({
        where: { id },
        include: {
          reads: { where: { userId }, select: { userId: true } },
          images: { orderBy: { position: "asc" } },
        },
      });
      if (!item) return null;
      return {
        ...serialize(item, await readBoundary(tx, userId)),
        illustrations: item.images
          .filter((image) => image.position > 0)
          .map(({ file, alt, caption, afterBlock }) => ({
            file,
            alt,
            caption: caption!,
            afterBlock,
          })),
      };
    },
    { isolationLevel: "RepeatableRead" }
  );

export const hasUnreadArticles = (userId: string) =>
  prisma.$transaction(
    async (tx) => {
      const where = unreadFilter(userId, await readBoundary(tx, userId));
      return Boolean(await tx.newsItem.findFirst({ where, select: { id: true } }));
    },
    { isolationLevel: "RepeatableRead" }
  );

export const readAllArticles = async (userId: string) => {
  await prisma.$executeRaw`
    INSERT INTO news_reads ("userId", "newsId")
    SELECT ${userId}, id FROM news_items
    ON CONFLICT DO NOTHING
  `;
};

export const readArticle = async (userId: string, newsId: string) => {
  const [{ found }] = await prisma.$queryRaw<{ found: boolean }[]>`
    WITH article AS (SELECT id FROM news_items WHERE id=${newsId}),
    marked AS (
      INSERT INTO news_reads ("userId","newsId")
      SELECT ${userId},id FROM article ON CONFLICT DO NOTHING
    )
    SELECT EXISTS (SELECT 1 FROM article) AS found
  `;
  return found;
};
