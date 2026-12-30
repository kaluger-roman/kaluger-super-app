import { lstatSync } from "fs";
import { resolve } from "path";

export const isNewsVideoFile = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z0-9][a-z0-9_-]{0,119}\.mp4$/.test(value);

export const newsVideoPath = (file: string): string =>
  resolve(process.env.NEWS_VIDEO_DIR || "news-videos", file);

export const newsVideoExists = (file: string): boolean =>
  isNewsVideoFile(file) &&
  (lstatSync(newsVideoPath(file), { throwIfNoEntry: false })?.isFile() ?? false);
