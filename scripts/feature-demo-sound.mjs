#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sourceIdentity } from "./feature-demo.mjs";
import { checkMediaTools, loadNarrationManifest, probeMedia } from "./feature-demo/media.mjs";
import { loadDemoScenario } from "./feature-demo/scenario.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SPEECH_RATE = 110;
const SHORT_TAKE_LIMIT_MS = 70_000;
const PREVIOUS_TIMING = { speechRate: 140, shortTakeLimitMs: 60_000 };
const LEAD_MS = 600;
const GAP_MS = 1200;
const TAIL_MS = 700;
const digest = (value) => createHash("sha256").update(value).digest("hex");
const usage = "node scripts/feature-demo-sound.mjs plan|pack --slug <slug> [--standalone] [--take <audio.wav> ...]";

const speechDurationMs = (text, speechRate) => {
  const words = text.trim().split(/\s+/).length;
  return Math.max(1600, Math.ceil(words * 60_000 / speechRate / 100) * 100 + 400);
};

// Keep a short product demo in one generation. Split longer narrations at sentence boundaries
// so a problem in one section need not consume a second generation of the whole video.
export const buildSoundTakes = (chapters, { speechRate = SPEECH_RATE, shortTakeLimitMs = SHORT_TAKE_LIMIT_MS } = {}) => {
  const lines = chapters.flatMap((chapter, chapterIndex) => chapter.steps.map((step, stepIndex) => ({
    chapterIndex, stepIndex, text: step.text, durationMs: speechDurationMs(step.text, speechRate),
  })));
  const totalMs = LEAD_MS + TAIL_MS + lines.reduce((sum, line) => sum + line.durationMs, 0) +
    Math.max(0, lines.length - 1) * GAP_MS;
  const limitMs = totalMs <= shortTakeLimitMs ? shortTakeLimitMs : 24_000;
  const groups = [];
  let group = [];
  let durationMs = LEAD_MS + TAIL_MS;
  for (const line of lines) {
    if (line.durationMs + LEAD_MS + TAIL_MS > 60_000) {
      throw new Error("Сократите длинную реплику диктора перед озвучкой.");
    }
    if (group.length && durationMs + GAP_MS + line.durationMs > limitMs) {
      groups.push(group);
      group = [];
      durationMs = LEAD_MS + TAIL_MS;
    }
    durationMs += (group.length ? GAP_MS : 0) + line.durationMs;
    group.push(line);
  }
  if (group.length) groups.push(group);
  return groups.map((groupLines, index) => {
    let startMs = LEAD_MS;
    const transcript = groupLines.map((line) => {
      const endMs = startMs + line.durationMs;
      const row = { text: line.text, start: startMs / 1000, end: endMs / 1000 };
      startMs = endMs + GAP_MS;
      return row;
    });
    return {
      index: index + 1,
      seconds: (startMs - GAP_MS + TAIL_MS) / 1000,
      transcript,
      steps: groupLines.map(({ chapterIndex, stepIndex }) => ({ chapterIndex, stepIndex })),
    };
  });
};

// Cut only in measured quiet gaps, keeping a little quiet before and after each phrase.
export const soundCuts = (take, pauses, durationMs) => {
  const rows = take.transcript;
  const toleranceMs = 600;
  const boundaries = [];
  for (let index = 0; index < rows.length - 1; index += 1) {
    const expectedEnd = rows[index].end * 1000;
    const expectedStart = rows[index + 1].start * 1000;
    const midpoint = (expectedEnd + expectedStart) / 2;
    const pause = pauses.filter((item) =>
      item.startMs <= expectedStart + toleranceMs && item.endMs >= expectedEnd - toleranceMs &&
      item.endMs - item.startMs >= 250)
      .sort((a, b) => Math.abs((a.startMs + a.endMs) / 2 - midpoint) -
        Math.abs((b.startMs + b.endMs) / 2 - midpoint))[0];
    if (!pause) throw new Error(`У озвучки части ${take.index} не найдена пауза между репликами ${index + 1} и ${index + 2}.`);
    const center = (pause.startMs + pause.endMs) / 2;
    boundaries.push({
      previousEnd: Math.min(center, pause.startMs + 180),
      nextStart: Math.max(center, pause.endMs - 130),
    });
  }
  const leading = pauses.find((pause) => pause.startMs <= 40 && pause.endMs <= rows[0].start * 1000 + toleranceMs);
  const trailing = pauses.find((pause) => pause.endMs >= durationMs - 100 &&
    pause.startMs >= rows.at(-1).end * 1000 - toleranceMs);
  return rows.map((row, index) => {
    const startMs = Math.round(index ? boundaries[index - 1].nextStart : Math.max(0, (leading?.endMs ?? 0) - 130));
    const endMs = Math.round(index < boundaries.length ? boundaries[index].previousEnd :
      Math.min(durationMs, (trailing?.startMs ?? durationMs) + 180));
    if (endMs - startMs < 400) throw new Error(`Не удалось безопасно выделить реплику ${index + 1} в части ${take.index}.`);
    return { startMs, endMs };
  });
};

export const checkDemoReview = (review, evidence, scenarioHash, sourceHash) => {
  if (review?.status !== "passed" || review.model !== "gpt-6.1-terra" || review.effort !== "high" ||
      review.scenarioHash !== scenarioHash || evidence?.scenarioHash !== scenarioHash ||
      evidence.sourceHash !== sourceHash || evidence.narration?.mode !== "captions-only" ||
      typeof evidence.videoPath !== "string" || !existsSync(evidence.videoPath)) {
    throw new Error("До Sound требуется успешная проверка сценария Terra High и актуальный пробный ролик с субтитрами.");
  }
};

export const parseSoundArgs = (args) => {
  const [command, ...argv] = args;
  const takes = [];
  let slug;
  let standalone = false;
  for (let index = 0; index < argv.length; index += 1) {
    const option = argv[index];
    if (option === "--standalone") {
      standalone = true;
      continue;
    }
    const value = argv[++index];
    if (!value || value.startsWith("--")) throw new Error(usage);
    if (option === "--slug") slug = value;
    else if (option === "--take") takes.push(resolve(value));
    else throw new Error(usage);
  }
  if (!["plan", "pack"].includes(command) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug ?? "") ||
      (command === "plan" && takes.length)) throw new Error(usage);
  return { command, slug, standalone, takes };
};

// Keep previously started recordings resumable when the default narration pace changes.
export const loadOrCreateSoundPlan = (planPath, chapters, textHash, voiceHash) => {
  const identity = { version: 1, textHash, voiceHash };
  if (!existsSync(planPath)) {
    const plan = { ...identity, takes: buildSoundTakes(chapters) };
    writeFileSync(planPath, `${JSON.stringify(plan, null, 2)}\n`, { flag: "wx" });
    return plan;
  }
  const saved = JSON.parse(readFileSync(planPath, "utf8"));
  const previous = { ...identity, takes: buildSoundTakes(chapters, PREVIOUS_TIMING) };
  const serialized = JSON.stringify(saved);
  if (serialized !== JSON.stringify(previous) &&
      serialized !== JSON.stringify({ ...identity, takes: buildSoundTakes(chapters) })) {
    throw new Error("План озвучки отличается от сохранённой версии.");
  }
  return saved;
};

const preparePlan = async (options) => {
  const { directory, scenario, scenarioHash } = await loadDemoScenario(ROOT, options);
  const review = JSON.parse(readFileSync(join(directory, "review.json"), "utf8"));
  if (typeof review?.dryRunResultPath !== "string") {
    throw new Error("Не указан результат предварительной проверки сценария.");
  }
  const evidence = JSON.parse(readFileSync(review.dryRunResultPath, "utf8"));
  checkDemoReview(review, evidence, scenarioHash, sourceIdentity(ROOT).sourceHash);
  const voice = spawnSync("git", ["config", "--local", "--get", "feature-demo.soundVoiceId"], { cwd: ROOT, encoding: "utf8" });
  if (voice.status !== 0 || !/^voice_[a-z0-9_]+$/i.test(voice.stdout.trim())) {
    throw new Error("В локальной Git-конфигурации репозитория не указан согласованный голос Sound.");
  }
  const voiceHash = digest(voice.stdout.trim());
  const textHash = digest(JSON.stringify(scenario.chapters.map((chapter) => chapter.steps.map((step) => step.text))));
  const soundDirectory = join(directory, "sound", `v1-${textHash.slice(0, 16)}-${voiceHash.slice(0, 12)}`);
  mkdirSync(soundDirectory, { recursive: true });
  // Only the fingerprint of the private voice reference is written to the local plan.
  const planPath = join(soundDirectory, "plan.json");
  const plan = loadOrCreateSoundPlan(planPath, scenario.chapters, textHash, voiceHash);
  return { scenario, plan, planPath, directory: soundDirectory };
};

const ffmpeg = (args) => {
  const result = spawnSync("ffmpeg", ["-hide_banner", "-nostats", ...args], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`FFmpeg: ${result.stderr?.trim().slice(-1500) || result.error?.message}`);
  return result.stderr;
};

const inspectTake = (file) => {
  const media = probeMedia(file);
  const durationMs = Math.round(Number(media.format?.duration) * 1000);
  if (!media.streams?.some((stream) => stream.codec_type === "audio") || !Number.isFinite(durationMs) || durationMs <= 0) {
    throw new Error("Не удалось измерить готовую озвучку Sound.");
  }
  const output = ffmpeg(["-i", file, "-af", "aformat=channel_layouts=mono,silencedetect=noise=-37dB:d=0.25,volumedetect", "-vn", "-f", "null", "-"]);
  const pauses = [];
  let startMs;
  for (const match of output.matchAll(/silence_(start|end):\s*([\d.]+)/g)) {
    if (match[1] === "start") startMs = Math.round(Number(match[2]) * 1000);
    else if (startMs !== undefined) {
      pauses.push({ startMs, endMs: Math.round(Number(match[2]) * 1000) });
      startMs = undefined;
    }
  }
  const peak = Number(output.match(/max_volume:\s*(-?[\d.]+) dB/)?.[1]);
  if (!Number.isFinite(peak) || peak < -50) throw new Error("Дорожка Sound слишком тихая для демонстрации.");
  return { durationMs, pauses, gainDb: Math.min(6, -3 - peak) };
};

const findReadyManifest = ({ scenario, plan, directory }) => {
  for (const entry of readdirSync(directory).sort().reverse()) {
    if (!entry.startsWith("tracks-")) continue;
    const path = join(directory, entry, "narration.json");
    try {
      const manifest = JSON.parse(readFileSync(path, "utf8"));
      if (manifest.textHash !== plan.textHash || manifest.voiceHash !== plan.voiceHash) continue;
      loadNarrationManifest(scenario.chapters, path);
      return path;
    } catch { /* An incomplete pack is kept for diagnosis, never treated as finished. */ }
  }
  return null;
};

export const packSound = ({ scenario, plan, directory }, files) => {
  if (files.length !== plan.takes.length) throw new Error("Передайте по одному готовому WAV для каждой части Sound, в порядке плана.");
  const output = mkdtempSync(join(directory, "tracks-"));
  const chapters = scenario.chapters.map((chapter) => new Array(chapter.steps.length));
  for (const [index, take] of plan.takes.entries()) {
    const file = files[index];
    const { durationMs, pauses, gainDb } = inspectTake(file);
    if (Math.abs(durationMs - take.seconds * 1000) > 500) throw new Error(`Длительность части ${take.index} расходится с планом Sound.`);
    const cuts = soundCuts(take, pauses, durationMs);
    for (const [stepIndex, cut] of cuts.entries()) {
      const { chapterIndex, stepIndex: chapterStepIndex } = take.steps[stepIndex];
      const name = `chapter-${chapterIndex + 1}-step-${chapterStepIndex + 1}.wav`;
      ffmpeg(["-v", "error", "-n", "-ss", String(cut.startMs / 1000), "-i", file,
        "-t", String((cut.endMs - cut.startMs) / 1000), "-af", `aformat=channel_layouts=mono,volume=${gainDb}dB`,
        "-ar", "48000", "-c:a", "pcm_s16le", join(output, name)]);
      chapters[chapterIndex][chapterStepIndex] = { text: take.transcript[stepIndex].text, file: name };
    }
  }
  const manifestPath = join(output, "narration.json");
  const manifest = { voice: "Sound · сохранённый русский диктор", textHash: plan.textHash, voiceHash: plan.voiceHash, chapters };
  // The manifest is the completion marker, written only after all speech cuts are present.
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx" });
  loadNarrationManifest(scenario.chapters, manifestPath);
  return manifestPath;
};

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const options = parseSoundArgs(process.argv.slice(2));
    checkMediaTools();
    const prepared = await preparePlan(options);
    const manifestPath = options.command === "pack" ? packSound(prepared, options.takes) : findReadyManifest(prepared);
    console.log(JSON.stringify({ planPath: prepared.planPath, directory: prepared.directory, manifestPath, takes: prepared.plan.takes }, null, 2));
  } catch (error) {
    console.error(`feature-demo-sound: ${error.message}`);
    process.exitCode = 1;
  }
}
