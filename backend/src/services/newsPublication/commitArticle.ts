import { NewsInputError } from "../../utils";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import type { NewsDraft, NewsPackage } from "../../types";
import { pushDisposition } from "../newsEditorial";

export const imageRows = ({
  cover,
  illustrations = [],
}: Pick<NewsDraft, "cover" | "illustrations">) => [
  ...(cover ? [{ ...cover, position: 0 }] : []),
  ...illustrations.map((image, index) => ({ ...image, position: index + 1 })),
];

const snapshotAudience = async (
  tx: Prisma.TransactionClient,
  newsId: string,
  publishedAt: Date,
  input: NewsPackage
) => {
  await tx.newsCampaign.create({
    data: {
      newsId,
      ...input.draft.push,
      url: input.url,
      digest: input.approval!.digest,
      expiresAt: new Date(publishedAt.getTime() + 86400000),
    },
  });
  await tx.$executeRaw`
    INSERT INTO news_deliveries ("newsId","subscriptionId","userId","bindingVersion","newsConsentVersion")
    SELECT ${newsId}, p.id,p."userId",p."bindingVersion",r."newsConsentVersion"
    FROM push_subscriptions p JOIN reminder_settings r ON r."userId"=p."userId"
    WHERE p.channel='WEB_PUSH' AND p."studentUserId" IS NULL AND p."newsProtocol" = 1 AND p."bindingEpoch" IS NOT NULL AND r."newsNotificationsEnabled"
  `;
};

export const commitArticle = async (input: NewsPackage, update: boolean) => {
  const { draft } = input;
  const { version, title, summary, content, videoFile } = draft;
  const disposition = pushDisposition(input);
  const fields = { title, summary, content, videoFile: videoFile ?? null };
  const images = imageRows(draft);
  try {
    return await prisma.$transaction(
      async (tx) => {
        const existing = await tx.newsItem.findUnique({ where: { version } });
        if (existing) {
          if (update && (draft.articleId !== existing.id || input.url !== "/news/" + existing.id))
            throw new NewsInputError("Адрес исправляемой новости не совпадает с опубликованным");
          if (update)
            await tx.newsItem.update({
              where: { version },
              data: {
                ...fields,
                images: { deleteMany: {}, create: images },
              },
            });
          return { id: existing.id, created: false, updated: update };
        }
        if (update || draft.articleId)
          throw new NewsInputError("Версия для исправления не найдена");
        const [{ publishedAt }] = await tx.$queryRaw<
          { publishedAt: Date }[]
        >`SELECT CURRENT_TIMESTAMP AT TIME ZONE 'UTC' AS "publishedAt"`;
        const { id } = await tx.newsItem.create({
          data: {
            id: "n-" + version,
            version,
            publishedAt,
            ...fields,
            images: { create: images },
            pushSkipReason: disposition === "SEND" ? null : disposition,
          },
        });
        if (disposition === "SEND") await snapshotAudience(tx, id, publishedAt, input);
        return { id, created: true, updated: false };
      },
      { isolationLevel: "RepeatableRead" }
    );
  } catch (error) {
    if (
      !update &&
      error instanceof Prisma.PrismaClientKnownRequestError &&
      ["P2002", "P2034"].includes(error.code)
    ) {
      const winner = await prisma.newsItem.findUnique({ where: { version } });
      if (winner) return { id: winner.id, created: false, updated: false };
    }
    throw error;
  }
};
