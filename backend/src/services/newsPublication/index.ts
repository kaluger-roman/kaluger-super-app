import { prisma } from "../../lib/prisma";
import { readPublicationPackage, verifyPackage } from "../newsEditorial";
import { processNewsDeliveries } from "../newsDelivery";
import { commitArticle } from "./commitArticle";
export { imageRows } from "./commitArticle";
export { exportArticle, publicationStatus } from "./report";

export const publishNews = async (
  value: unknown,
  version: string,
  digest: string,
  update = false
) => {
  readPublicationPackage(value, version, digest);
  const lookup = () => prisma.newsItem.findUnique({ where: { version }, select: { id: true } });
  const existing = update ? null : await lookup();
  const commit = async () => {
    if (existing) return { id: existing.id, created: false, updated: false };
    try {
      const input = await verifyPackage(value, version, digest);
      return await commitArticle(input, update);
    } catch (error) {
      const winner = update ? null : await lookup();
      if (winner) return { id: winner.id, created: false, updated: false };
      throw error;
    }
  };
  const result = await commit();
  if (!result.updated) {
    try {
      await processNewsDeliveries(result.id);
    } catch {
      console.error("Статья опубликована. Не удалось завершить обработку очереди новостей");
    }
  }
  return result;
};

export { attachNewsVideo } from "./attachVideo";
