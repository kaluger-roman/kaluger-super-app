import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import type { NewsImageData, NewsPackage } from "../../types";
import { validateVersion } from "./newsEditorial.validators";

export const backendRoot = resolve(__dirname, "../../..");
export const editorialFile = (
  root: string,
  group: "drafts" | "approvals" | "packages",
  version: string
) => resolve(root, ".news-drafts", group, validateVersion(version) + ".json");

export const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
export const save = (
  root: string,
  group: "approvals" | "packages",
  version: string,
  input: unknown
) => {
  const path = editorialFile(root, group, version);
  mkdirSync(resolve(root, ".news-drafts", group), { recursive: true });
  const tmp = path + "." + randomUUID();
  writeFileSync(tmp, JSON.stringify(input, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  renameSync(tmp, path);
  return path;
};

export const renderPreview = ({ draft, url }: NewsPackage) => {
  const lines = [draft.version, draft.releaseDate, url, draft.title, draft.summary];
  const show = ({ file, alt, caption }: NewsImageData & { caption?: string }) => {
    lines.push(resolve(process.env.NEWS_VIDEO_DIR || "news-videos", file), alt);
    if (caption) lines.push(caption);
  };
  if (draft.cover) show(draft.cover);
  let block = 0;
  for (const line of draft.content.split("\n")) {
    lines.push(line);
    if (!line.trim()) continue;
    block++;
    draft.illustrations?.filter((image) => image.afterBlock === block).forEach(show);
  }
  draft.illustrations?.filter((image) => image.afterBlock == null).forEach(show);
  if (draft.videoFile)
    lines.push(resolve(process.env.NEWS_VIDEO_DIR || "news-videos", draft.videoFile));
  lines.push("Уведомление", draft.push.title, draft.push.body, url);
  return lines.join("\n");
};
