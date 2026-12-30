import { NewsInputError } from "../utils";
import { reportNewsError } from "./newsCommand";
import { parseArgs } from "node:util";
import { prisma } from "../lib/prisma";
import { validateVersion } from "../services/newsEditorial";
import { publicationStatus } from "../services/newsPublication";
import { recoverNewsDeliveries } from "../services/newsDelivery";

const main = async () => {
  const { values } = parseArgs({
    options: { version: { type: "string" }, "recover-restored-snapshot": { type: "boolean" } },
  });
  if (values["recover-restored-snapshot"] && values.version === undefined) {
    const { count } = await recoverNewsDeliveries();
    console.log("Незавершённые доставки из восстановленного снимка переведены в UNKNOWN", count);
    return;
  }
  if (values["recover-restored-snapshot"]) throw new NewsInputError("Неверные параметры");
  console.log(JSON.stringify(await publicationStatus(validateVersion(values.version)), null, 2));
};

if (require.main === module)
  main()
    .catch(reportNewsError)
    .finally(() => prisma.$disconnect());
