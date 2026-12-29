import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { storyIdsFromSpec, validateScenario } from "./presentation.mjs";

export const hashFile = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");

export const loadDemoScenario = async (root, { slug, standalone = false }) => {
  const directory = standalone
    ? join(root, ".codex/workflow/feature-demo", slug)
    : join(root, ".codex/workflow/auto-feature", slug, "demo");
  const scenarioPath = join(directory, "scenario.mjs");
  const scenarioHash = hashFile(scenarioPath);
  const { default: scenario } = await import(pathToFileURL(scenarioPath).href);
  const storyIds = standalone ? [] : storyIdsFromSpec(readFileSync(join(root, "specs", slug, "spec.md"), "utf8"));
  validateScenario(scenario, storyIds, { standalone });
  return { directory, scenarioPath, scenarioHash, scenario };
};
