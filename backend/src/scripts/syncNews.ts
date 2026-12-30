import { NewsInputError } from "../utils";
import { reportNewsError } from "./newsCommand";
import { existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";
import { prisma } from "../lib/prisma";
import {
  readJson,
  record,
  requiredText,
  validateAttachments,
  validateArticleId,
  validateVersion,
} from "../services/newsEditorial";
import { inspectNewsMedia } from "../services/newsMedia";
import { imageRows } from "../services/newsPublication";

const NEWS_DIR = resolve(__dirname, "../../prisma/news");

const parseEntry = (input: unknown) => {
  const raw = record(input, [
    "id",
    "title",
    "summary",
    "content",
    "version",
    "publishedAt",
    "cover",
    "illustrations",
    "videoFile",
  ]);
  const version = validateVersion(raw.version);
  const title = requiredText(raw.title, "title", 200);
  const summary = raw.summary === undefined ? undefined : requiredText(raw.summary, "summary", 220);
  const content = requiredText(raw.content, "content");
  const publishedAt = new Date(requiredText(raw.publishedAt, "publishedAt"));
  if (!Number.isFinite(publishedAt.getTime()))
    throw new NewsInputError("Проверьте дату публикации");
  const id = raw.id === undefined ? undefined : validateArticleId(raw.id);
  return {
    version,
    title,
    summary,
    content,
    publishedAt,
    id,
    ...validateAttachments(raw, content),
  };
};

export const syncNews = async (directory: string, db: PrismaClient) => {
  if (!existsSync(directory)) return;
  const files = readdirSync(directory)
    .filter((file) => file.endsWith(".json"))
    .sort();
  const entries = files.map((file) => parseEntry(readJson(resolve(directory, file))));
  if (new Set(entries.map((entry) => entry.version)).size !== entries.length)
    throw new NewsInputError("В архиве повторяются версии новостей");
  let created = 0;
  for (const entry of entries) {
    const { id, version, title, summary, content, publishedAt, videoFile } = entry;
    const existing = await db.newsItem.findUnique({
      where: { version },
      include: { images: true },
    });
    const images = imageRows(entry);
    if (existing) {
      const known = [...existing.images.map((image) => image.file), existing.videoFile];
      for (const file of known)
        if (file)
          await inspectNewsMedia(file).catch(() =>
            console.warn("Недоступно прежнее вложение новости", file)
          );
      // Existing articles have their own current editorial revision. Import cannot edit it.
      continue;
    }
    // Every archive entry describes a previously published article. Its text must be
    // recoverable even when the independently backed-up media catalog is incomplete.
    for (const file of [...images.map((image) => image.file), videoFile]) {
      if (file)
        await inspectNewsMedia(file).catch(() =>
          console.warn("Недоступно архивное вложение новости", file)
        );
    }
    try {
      await db.newsItem.create({
        data: {
          id: id ?? "n-" + version,
          version,
          title,
          summary,
          content,
          publishedAt,
          videoFile,
          pushSkipReason: "ARCHIVE",
          images: { create: images },
        },
      });
      created++;
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== "P2002" ||
        !(await db.newsItem.findUnique({ where: { version } }))
      )
        throw error;
    }
  }
  console.log("Синхронизация завершена. Создано", created, "пропущено", entries.length - created);
};

if (require.main === module)
  syncNews(NEWS_DIR, prisma)
    .catch(reportNewsError)
    .finally(() => prisma.$disconnect());
