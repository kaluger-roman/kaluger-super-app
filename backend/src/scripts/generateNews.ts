import { NewsInputError, isNewsVideoFile } from "../utils";
import { reportNewsError } from "./newsCommand";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  backendRoot,
  editorialFile,
  prepareMaterial,
  readJson,
  requiredText,
  validateVersion,
} from "../services/newsEditorial";
import { inspectNewsMedia } from "../services/newsMedia";

export const generateNews = async (args: string[]) => {
  const root = backendRoot;
  const { values } = parseArgs({
    args,
    options: {
      input: { type: "string" },
      update: { type: "boolean" },
      version: { type: "string" },
      title: { type: "string" },
      summary: { type: "string" },
      content: { type: "string" },
      video: { type: "string" },
    },
  });
  if (
    values.input !== undefined &&
    Object.keys(values).some((key) => key !== "input" && key !== "update")
  )
    throw new NewsInputError("Передайте только --input с путём к JSON");
  if (values.update && values.input === undefined)
    throw new NewsInputError("Для исправления передайте --input");
  const input =
    values.input !== undefined
      ? (await prepareMaterial(readJson(values.input))).draft
      : {
          version: validateVersion(values.version),
          title: requiredText(values.title, "title", 200),
          content: requiredText(values.content, "content"),
          summary:
            values.summary === undefined ? undefined : requiredText(values.summary, "summary", 220),
          videoFile: values.video,
        };
  if (values.video !== undefined) {
    if (!isNewsVideoFile(values.video)) throw new NewsInputError("Недопустимое имя MP4");
    await inspectNewsMedia(values.video);
  }
  const { version } = input;
  const articleId = "articleId" in input ? input.articleId : undefined;
  if (Boolean(values.update) !== Boolean(articleId))
    throw new NewsInputError("Для исправления укажите --update и исходный articleId в JSON");
  const path = editorialFile(root, "drafts", version);
  const archive = resolve(root, "prisma/news");
  const duplicate =
    existsSync(archive) &&
    readdirSync(archive)
      .filter((name) => name.endsWith(".json"))
      .some(
        (name) =>
          name === version + ".json" ||
          JSON.parse(readFileSync(resolve(archive, name), "utf8")).version === version
      );
  if ((!values.update && duplicate) || existsSync(path))
    throw new NewsInputError("Новость этой версии уже существует");
  mkdirSync(resolve(root, ".news-drafts/drafts"), { recursive: true });
  writeFileSync(path, JSON.stringify(input, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  return path;
};

if (require.main === module)
  generateNews(process.argv.slice(2))
    .then((path) => console.log("Черновик сохранён", path))
    .catch(reportNewsError);
