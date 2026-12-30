import { constants } from "node:fs";
import type { BigIntStats } from "node:fs";
import { lstat, open } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { resolve } from "node:path";
import { NewsInputError, newsMediaType } from "../../utils";
import { validMediaFormat } from "./format";

const MAX_VALIDATED_FILES = 64;
const validations = new Map<string, { identity: string; valid: Promise<boolean> }>();

const fileIdentity = ({ dev, ino, size, mtimeNs, ctimeNs }: BigIntStats) =>
  [dev, ino, size, mtimeNs, ctimeNs].join(":");

// Published files are checked once per file identity, including concurrent GET and HEAD requests.
const validatePublishedFile = (
  path: string,
  identity: string,
  handle: FileHandle,
  size: number,
  type: string
) => {
  const cached = validations.get(path);
  if (cached?.identity === identity) return cached.valid;
  const valid = validMediaFormat(handle, size, type, false).catch((error: unknown) => {
    if (validations.get(path)?.valid === valid) validations.delete(path);
    throw error;
  });
  validations.delete(path);
  validations.set(path, { identity, valid });
  if (validations.size > MAX_VALIDATED_FILES) {
    const oldest = validations.keys().next().value;
    if (oldest !== undefined) validations.delete(oldest);
  }
  return valid;
};

export const openMedia = async (file: string, inspectContent = false) => {
  const type = newsMediaType(file);
  const directory = resolve(process.env.NEWS_VIDEO_DIR || "news-videos");
  if (!type || !(await lstat(directory)).isDirectory())
    throw new NewsInputError("Недопустимое вложение");
  const path = resolve(directory, file);
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat({ bigint: true });
    const size = Number(stat.size);
    if (!stat.isFile() || !Number.isSafeInteger(size))
      throw new NewsInputError("Неверный формат вложения");
    const identity = fileIdentity(stat);
    const valid = inspectContent
      ? await validMediaFormat(handle, size, type, true)
      : await validatePublishedFile(path, identity, handle, size, type);
    if (!valid || fileIdentity(await handle.stat({ bigint: true })) !== identity)
      throw new NewsInputError("Неверный формат вложения");
    return { handle, size, type, path };
  } catch (error) {
    await handle.close();
    throw error;
  }
};
