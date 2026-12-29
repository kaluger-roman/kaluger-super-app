#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync,
  renameSync, rmSync, writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { recordChapter, renderCaptions } from "./feature-demo/browser.mjs";
import { checkMediaTools, encodeChapter, joinChapters, prepareNarration } from "./feature-demo/media.mjs";
import { renderPlayer, storyIdsFromSpec, validateScenario } from "./feature-demo/presentation.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const usage = "node scripts/feature-demo.mjs --slug <feature-slug> [--voice Milena | --silent | --narration-manifest <file.json>]";

export const parseArgs = (argv) => {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--silent") {
      options.silent = true;
      continue;
    }
    if (arg === "--slug" || arg === "--voice" || arg === "--narration-manifest") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error(`Укажите значение ${arg}.`);
      options[arg.slice(2)] = value;
      index += 1;
      continue;
    }
    throw new Error(`Неизвестный параметр ${arg}. ${usage}`);
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(options.slug ?? "")) {
    throw new Error(`Укажите безопасный slug фичи. ${usage}`);
  }
  if (options["narration-manifest"] && (options.silent || options.voice)) {
    throw new Error("Готовую озвучку нельзя объединять с --voice или --silent.");
  }
  return options;
};

const hashFile = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");

// Include uncommitted and new source files so a local-only feature can also identify its recording
// and a resumed run can tell whether a previously recorded build has changed.
export const sourceIdentity = (root) => {
  const git = (...args) => execFileSync("git", args, { cwd: root, maxBuffer: 128 * 1024 * 1024 });
  const revision = git("rev-parse", "HEAD").toString().trim();
  const diff = git("diff", "--no-ext-diff", "--binary", "HEAD");
  const untracked = git("ls-files", "--others", "--exclude-standard", "-z").toString().split("\0").filter(Boolean);
  const hash = createHash("sha256").update(revision).update(diff);
  for (const relativePath of untracked.sort()) {
    const path = join(root, relativePath);
    hash.update(relativePath).update("\0");
    hash.update(lstatSync(path).isSymbolicLink() ? readlinkSync(path) : readFileSync(path)).update("\0");
  }
  return { revision, dirty: Boolean(diff.length || untracked.length), sourceHash: hash.digest("hex") };
};

const currentQaUrl = () => {
  let url;
  try {
    ({ url } = JSON.parse(execFileSync("bash", [join(ROOT, "scripts/qa-stack.sh"), "port"], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    })));
  } catch {
    throw new Error("QA-стенд текущего worktree недоступен. Запустите bash scripts/qa-stack.sh up.");
  }
  const parsed = new URL(url);
  if (parsed.protocol !== "http:" || parsed.hostname !== "localhost" || !parsed.port) {
    throw new Error("Для записи необходим локальный QA-стенд с отдельным портом.");
  }
  return parsed.origin;
};

const loadPlaywright = () => {
  const require = createRequire(join(ROOT, "frontend/package.json"));
  try {
    return require("@playwright/test");
  } catch {
    throw new Error("Playwright текущего worktree не установлен. Выполните bash scripts/setup-local.sh и установите Chromium.");
  }
};

const log = (message) => process.stderr.write(`feature-demo: ${message}\n`);

const runDemo = async (options) => {
  const { slug } = options;
  const demoDirectory = join(ROOT, ".codex/workflow/auto-feature", slug, "demo");
  const scenarioPath = join(demoDirectory, "scenario.mjs");
  const spec = readFileSync(join(ROOT, "specs", slug, "spec.md"), "utf8");
  const scenarioHash = hashFile(scenarioPath);
  const { default: scenario } = await import(pathToFileURL(scenarioPath).href);
  validateScenario(scenario, storyIdsFromSpec(spec));
  checkMediaTools();
  const baseURL = currentQaUrl();
  const { chromium, expect } = loadPlaywright();
  const source = sourceIdentity(ROOT);

  mkdirSync(demoDirectory, { recursive: true });
  const output = mkdtempSync(join(demoDirectory, `run-${new Date().toISOString().replace(/[:.]/g, "-")}-`));
  const work = join(output, "work");
  mkdirSync(work);
  const directories = scenario.chapters.map((_, index) => {
    const path = join(work, `chapter-${index + 1}`);
    mkdirSync(path);
    return path;
  });
  try {
    log("Подготовка озвучки и субтитров.");
    const { narration, tracks } = prepareNarration(scenario.chapters, work, options);
    if (narration.mode !== "voice") log(narration.reason);
    // Use the same synthetic devices as the E2E Chromium project, never the Mac camera or microphone.
    const browser = await chromium.launch({
      headless: true,
      args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
    });
    const encoded = [];
    try {
      const captions = await renderCaptions(browser, scenario.chapters, directories);
      for (const [index, chapter] of scenario.chapters.entries()) {
        log(`Запись ${index + 1}/${scenario.chapters.length}: ${chapter.title}`);
        const directory = directories[index];
        const captured = await recordChapter({
          browser, baseURL, expect, chapter, directory,
          voiceTracks: tracks[index], captionPaths: captions[index],
        });
        const clip = encodeChapter({ ...captured, directory });
        encoded.push({
          title: chapter.title,
          storyIds: chapter.storyIds,
          durationMs: clip.durationMs,
          relativePath: `chapter-${index + 1}/chapter.mp4`,
        });
      }
    } finally {
      await browser.close();
    }
    log("Сборка MP4 и оглавления.");
    const movie = joinChapters({ title: scenario.title, chapters: encoded, directory: work, narration });
    if (sourceIdentity(ROOT).sourceHash !== source.sourceHash || hashFile(scenarioPath) !== scenarioHash) {
      throw new Error("Исходники или сценарий изменились во время записи. Перезапустите демо для новой версии.");
    }
    const videoPath = join(output, "demo.mp4");
    const playerPath = join(output, "index.html");
    const resultPath = join(output, "result.json");
    const result = {
      version: 1,
      slug,
      title: scenario.title,
      ...source,
      scenarioPath,
      scenarioHash,
      videoPath,
      playerPath,
      resultPath,
      narration,
      durationMs: movie.durationMs,
      chapters: movie.chapters,
      omitted: scenario.omitted ?? [],
    };
    renameSync(movie.path, videoPath);
    writeFileSync(playerPath, renderPlayer(result), "utf8");
    // Remove only this run's intermediates after successful encoding. The final files and earlier
    // runs remain available, and a failed recording has no result.json completion marker.
    rmSync(work, { recursive: true, force: true });
    const resultTemp = join(output, "result.tmp.json");
    writeFileSync(resultTemp, `${JSON.stringify(result, null, 2)}\n`, "utf8");
    renameSync(resultTemp, resultPath);
    return result;
  } catch (error) {
    log(`Незавершённая запись: ${output}`);
    throw error;
  }
};

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.slice(2).includes("--help")) {
    console.log(usage);
  } else {
    try {
      const result = await runDemo(parseArgs(process.argv.slice(2)));
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    } catch (error) {
      console.error(`feature-demo: ${error.message}`);
      process.exitCode = 1;
    }
  }
}
