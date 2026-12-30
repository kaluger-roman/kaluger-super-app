import { parseArgs } from "node:util";
import { prisma } from "../lib/prisma";
import { attachNewsVideo, exportArticle } from "../services/newsPublication";
import { reportNewsError } from "./newsCommand";

const main = async () => {
  const { values } = parseArgs({
    options: { version: { type: "string" }, video: { type: "string" }, digest: { type: "string" } },
  });
  const id = await attachNewsVideo(values.version, values.video, values.digest);
  console.log(JSON.stringify(await exportArticle(id), null, 2));
};

if (require.main === module)
  main()
    .catch(reportNewsError)
    .finally(() => prisma.$disconnect());
