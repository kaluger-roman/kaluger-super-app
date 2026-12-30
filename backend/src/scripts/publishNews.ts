import { NewsInputError } from "../utils";
import { reportNewsError } from "./newsCommand";
import { parseArgs } from "node:util";
import { prisma } from "../lib/prisma";
import { validateVersion } from "../services/newsEditorial";
import { publishNews, publicationStatus, exportArticle } from "../services/newsPublication";

const main = async () => {
  const { values } = parseArgs({
    options: {
      version: { type: "string" },
      digest: { type: "string" },
      update: { type: "boolean" },
    },
  });
  const version = validateVersion(values.version);
  if (!values.digest || process.stdin.isTTY)
    throw new NewsInputError("Укажите пакет через stdin и разрешённый отпечаток выпуска");
  let json = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) json += chunk;
  const result = await publishNews(JSON.parse(json), version, values.digest, values.update);
  console.error(
    result.created
      ? "Статья опубликована"
      : result.updated
        ? "Статья обновлена"
        : "Статья уже опубликована"
  );
  try {
    console.log(JSON.stringify(await exportArticle(result.id), null, 2));
    console.error(JSON.stringify(await publicationStatus(version), null, 2));
  } catch {
    console.error("Статья доступна. Не удалось получить архив или отчёт, проверьте news:status");
  }
};

if (require.main === module)
  main()
    .catch(reportNewsError)
    .finally(() => prisma.$disconnect());
