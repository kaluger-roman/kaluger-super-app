import { reportNewsError } from "./newsCommand";
import { parseArgs } from "node:util";
import { previewNews, validateVersion } from "../services/newsEditorial";

export const printPreview = ({
  preview,
  send,
  skip,
  digest,
  disposition,
  path,
}: Awaited<ReturnType<typeof previewNews>>) => {
  console.log(preview);
  console.log("С push (send)", send);
  console.log("Без push (skip)", skip);
  console.log("Решение о рассылке", disposition);
  console.log("Пакет выпуска", path, "\nD", digest);
};

const main = async () => {
  const { values } = parseArgs({ options: { version: { type: "string" } } });
  printPreview(await previewNews(validateVersion(values.version)));
};

if (require.main === module) main().catch(reportNewsError);
