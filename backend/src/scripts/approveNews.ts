import { NewsInputError } from "../utils";
import { reportNewsError } from "./newsCommand";
import { parseArgs } from "node:util";
import { approveNews, validateVersion } from "../services/newsEditorial";
import { printPreview } from "./previewNews";

const main = async () => {
  const {
    values: { version, decision, digest },
  } = parseArgs({
    options: {
      version: { type: "string" },
      decision: { type: "string" },
      digest: { type: "string" },
    },
  });
  if (!digest || (decision !== "send" && decision !== "skip"))
    throw new NewsInputError("Укажите --decision send|skip и --digest из предпросмотра");
  printPreview(await approveNews(validateVersion(version), decision, digest));
};

if (require.main === module) main().catch(reportNewsError);
