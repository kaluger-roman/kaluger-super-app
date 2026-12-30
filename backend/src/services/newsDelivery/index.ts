import { prisma } from "../../lib/prisma";
import { ambiguous, attemptDelivery, ready, CLAIM_TIMEOUT_MS } from "./attemptDelivery";
export { recoverNewsDeliveries } from "./attemptDelivery";

export const processNewsDeliveries = async (newsId?: string) => {
  const now = new Date();
  await prisma.newsDelivery.updateMany({
    where: {
      newsId,
      status: "IN_FLIGHT",
      claimedAt: { lt: new Date(now.getTime() - CLAIM_TIMEOUT_MS) },
    },
    data: ambiguous("WORKER_INTERRUPTED"),
  });
  await prisma.newsDelivery.updateMany({
    where: { newsId, status: { in: ["PENDING", "RETRY"] }, campaign: { expiresAt: { lte: now } } },
    data: { status: "FAILED", reason: "EXPIRED", nextAttemptAt: null },
  });
  const rows = await prisma.newsDelivery.findMany({
    where: { newsId, ...ready(now) },
    include: { campaign: true },
    orderBy: [{ campaign: { expiresAt: "asc" } }, { newsId: "asc" }, { subscriptionId: "asc" }],
    take: 50,
  });
  for (let i = 0; i < rows.length; i += 5) {
    await Promise.all(
      rows.slice(i, i + 5).map((row) =>
        attemptDelivery(row).catch(() => {
          console.error("Не удалось завершить попытку доставки новости");
        })
      )
    );
  }
};
