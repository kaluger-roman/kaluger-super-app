import { NewsInputError, isNewsImageFile, isNewsVideoFile } from "../../utils";
import type { NewsDraft, NewsIllustration, NewsImageData } from "../../types";

export const record = (input: unknown, keys: string[]) => {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !keys.includes(key))
  ) {
    throw new NewsInputError("Неверная структура или неизвестные поля новости");
  }
  return input as Record<string, unknown>;
};

export const requiredText = (value: unknown, name: string, max?: number) => {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.includes("\0") ||
    (max && Array.from(value).length > max)
  )
    throw new NewsInputError("Проверьте поле " + name);
  return value;
};

export const validateVersion = (value: unknown) => {
  const version = requiredText(value, "version");
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(version) || version.includes(".."))
    throw new NewsInputError("Неверная версия новости");
  return version;
};

export const validateArticleId = (value: unknown) => {
  const id = validateVersion(value);
  if (id.toLowerCase() === "has-unread") throw new NewsInputError("Адрес новости зарезервирован");
  return id;
};

const imageData = (input: Record<string, unknown>): NewsImageData => {
  const { file, alt } = input;
  if (!isNewsImageFile(file)) throw new NewsInputError("Неверное имя изображения");
  return { file, alt: requiredText(alt, "alt") };
};

export const validateAttachments = (input: Record<string, unknown>, content: string) => {
  const cover =
    input.cover === undefined ? undefined : imageData(record(input.cover, ["file", "alt"]));
  const { videoFile } = input;
  if (videoFile !== undefined && !isNewsVideoFile(videoFile))
    throw new NewsInputError("Неверное имя видео");
  const blocks = content.split("\n").filter((line) => line.trim()).length;
  let previous = 0;
  let illustrations: NewsIllustration[] | undefined;
  if (input.illustrations !== undefined) {
    if (!Array.isArray(input.illustrations))
      throw new NewsInputError("Проверьте список иллюстраций");
    illustrations = input.illustrations.map((value) => {
      const item = record(value, ["file", "alt", "caption", "afterBlock"]);
      const { file, alt } = imageData(item);
      const { afterBlock } = item;
      if (file === cover?.file) throw new NewsInputError("Обложка повторяется в иллюстрациях");
      if (
        afterBlock != null &&
        (typeof afterBlock !== "number" ||
          !Number.isInteger(afterBlock) ||
          afterBlock < 1 ||
          afterBlock > blocks ||
          afterBlock < previous)
      ) {
        throw new NewsInputError("Проверьте позиции иллюстраций");
      }
      previous = afterBlock ?? Infinity;
      return { file, alt, caption: requiredText(item.caption, "caption"), afterBlock };
    });
  }
  return { cover, illustrations, videoFile };
};

export const validateDraft = (value: unknown): NewsDraft => {
  const input = record(value, [
    "version",
    "articleId",
    "releaseDate",
    "title",
    "summary",
    "content",
    "cover",
    "illustrations",
    "videoFile",
    "push",
  ]);
  const version = validateVersion(input.version);
  const articleId = input.articleId === undefined ? undefined : validateArticleId(input.articleId);
  const title = requiredText(input.title, "title", 200);
  const summary = requiredText(input.summary, "summary", 220);
  if (/\r|\n/.test(summary) || summary.trim().split(/[.?!…]+\s+/u).length > 2)
    throw new NewsInputError("Анонс должен состоять из одного или двух предложений");
  const content = requiredText(input.content, "content");
  if (
    !content
      .split("\n")
      .some(
        (line) =>
          line.trim() && !/^\*\*(?:(?!\*\*).)+\*\*$/.test(line.trim()) && /[\p{L}\p{N}]/u.test(line)
      )
  )
    throw new NewsInputError("Добавьте основной текст новости");
  const releaseDate = requiredText(input.releaseDate, "releaseDate");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(releaseDate) ||
    !Number.isFinite(Date.parse(releaseDate)) ||
    new Date(releaseDate).toISOString().slice(0, 10) !== releaseDate
  )
    throw new NewsInputError("Проверьте дату выпуска");
  const push = record(input.push, ["title", "body"]);
  return {
    version,
    ...(articleId && { articleId }),
    releaseDate,
    title,
    summary,
    content,
    ...validateAttachments(input, content),
    push: {
      title: requiredText(push.title, "push.title", 60),
      body: requiredText(push.body, "push.body", 150),
    },
  };
};
