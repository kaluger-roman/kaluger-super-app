import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs, sourceIdentity } from "../feature-demo.mjs";
import { loadDemoScenario } from "../feature-demo/scenario.mjs";
import { encodeChapter, joinChapters, loadNarrationManifest, prepareNarration, probeMedia } from "../feature-demo/media.mjs";
import {
  chapterMetadata, formatTimecode, minimumStepMs, renderPlayer, resultHoldMs,
  storyIdsFromSpec, validateScenario,
} from "../feature-demo/presentation.mjs";

const scenario = () => ({
  title: "Уроки",
  chapters: [{
    title: "Оплата",
    storyIds: ["US1"],
    prepare: async () => {},
    steps: [{ text: "Отмечаем оплату урока.", run: async () => {} }],
  }],
  omitted: [{ storyId: "US2", reason: "Нужен второй участник звонка." }],
});

test("the CLI accepts the scenario options and confines the slug to the workflow directory", () => {
  assert.deepEqual(parseArgs(["--slug", "044-refunds", "--voice", "Milena", "--silent"]), {
    slug: "044-refunds", voice: "Milena", silent: true,
  });
  for (const slug of ["", "../other", "codex/task", "/tmp/file"]) {
    assert.throws(() => parseArgs(["--slug", slug]), /slug|значение/);
  }
  assert.throws(() => parseArgs(["--slug", "feature", "--voice"]), /значение/);
  assert.deepEqual(parseArgs(["--slug", "feature", "--narration-manifest", "voice.json"]),
    { slug: "feature", "narration-manifest": "voice.json" });
  assert.throws(() => parseArgs(["--slug", "feature", "--narration-manifest", "voice.json", "--silent"]), /нельзя/);
});

test("every documented story is mapped to a recorded chapter or an explicit omission", () => {
  const ids = storyIdsFromSpec("### User Story 1 - Оплата (Priority: P1)\n\n### User Story 2 — Звонок (Priority: P2)");
  assert.deepEqual(ids, ["US1", "US2"]);
  assert.equal(validateScenario(scenario(), ids).chapters.length, 1);
  assert.throws(() => validateScenario({ ...scenario(), omitted: [] }, ids), /US2/);
  assert.throws(() => validateScenario(scenario(), ["US1"]), /US2/);
  const invalidStep = scenario();
  invalidStep.chapters[0].steps[0].run = null;
  assert.throws(() => validateScenario(invalidStep, ids), /text и run/);
});

test("a standalone overview can be loaded without a spec or auto-feature state", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "standalone-feature-demo-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const options = parseArgs(["--slug", "lessons-overview", "--standalone", "--silent"]);
  assert.equal(options.standalone, true);
  const directory = join(root, ".codex/workflow/feature-demo", "lessons-overview");
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "scenario.mjs"), `export default {
    title: "Уроки", chapters: [{ title: "Расписание", prepare() {}, steps: [{ text: "Откроем расписание.", run() {} }] }],
    omitted: [{ topic: "Перенос урока", reason: "Отдельный обзор" }]
  }`);
  const loaded = await loadDemoScenario(root, options);
  assert.equal(loaded.directory, directory);
  assert.equal(loaded.scenario.chapters[0].title, "Расписание");
  assert.throws(() => validateScenario(loaded.scenario, ["US1"]), /storyIds/);
  const player = renderPlayer({ title: loaded.scenario.title, durationMs: 4000, narration: { mode: "captions-only" },
    chapters: [{ title: "Расписание", startMs: 0, endMs: 4000 }], omitted: loaded.scenario.omitted });
  assert.ok(player.includes("Перенос урока"));
});

test("voice length, reading time and a separate result hold set the demonstration pace", () => {
  const short = "Готово.";
  assert.equal(minimumStepMs(short), 4000);
  assert.equal(minimumStepMs(short, 10_000), 10_850);
  assert.equal(resultHoldMs(short, 10_000, 2000), 8850);
  assert.equal(resultHoldMs(short, 2000, 9000), 2200);
  assert.ok(minimumStepMs("слово ".repeat(30)) > 12_000);
});

test("the local player and MP4 metadata preserve chapter timecodes and escape user text", () => {
  const chapters = [
    { title: "Открыть <форму>", storyIds: ["US1"], startMs: 0, endMs: 65_432 },
    { title: "Детали #1; оплата=1000", storyIds: ["US2"], startMs: 65_432, endMs: 88_000 },
  ];
  assert.equal(formatTimecode(65_432), "01:05");
  assert.equal(formatTimecode(3_661_400), "01:01:01");
  const metadata = chapterMetadata("Демо", chapters);
  assert.match(metadata, /START=65432\nEND=88000\ntitle=Детали \\#1\\; оплата\\=1000/);
  const player = renderPlayer({
    title: "<Демо>", chapters, durationMs: 88_000, narration: { mode: "voice" },
    omitted: [{ storyId: "US3", reason: "<вариант>" }],
  });
  assert.ok(player.includes('data-time="65.432"'));
  assert.ok(player.includes("01:05"));
  assert.ok(player.includes("&lt;Демо&gt;"));
  assert.ok(player.includes("&lt;вариант&gt;"));
  assert.ok(player.includes('src="demo.mp4"'));
});

test("workflow artifacts are ignored when identifying a recorded revision, source edits are not", (t) => {
  const root = mkdtempSync(join(tmpdir(), "feature-demo-source-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
  git("init", "-q");
  writeFileSync(join(root, ".gitignore"), ".codex/\n");
  writeFileSync(join(root, "app.js"), "first");
  git("add", ".");
  git("-c", "user.name=Demo test", "-c", "user.email=demo@example.test", "commit", "-qm", "base");
  const initial = sourceIdentity(root);
  mkdirSync(join(root, ".codex"));
  writeFileSync(join(root, ".codex/result.json"), "demo");
  assert.deepEqual(sourceIdentity(root), initial);
  writeFileSync(join(root, "app.js"), "changed");
  const dirty = sourceIdentity(root);
  assert.equal(dirty.revision, initial.revision);
  assert.equal(dirty.dirty, true);
  assert.notEqual(dirty.sourceHash, initial.sourceHash);
  writeFileSync(join(root, "extra.js"), "new source");
  assert.notEqual(sourceIdentity(root).sourceHash, dirty.sourceHash);
});

test("silent mode still has a caption timeline for every step", () => {
  const { narration, tracks } = prepareNarration(scenario().chapters, "/unused", { silent: true });
  assert.equal(narration.mode, "captions-only");
  assert.ok(narration.reason);
  assert.deepEqual(tracks, [[null]]);
});

test("prepared narration rejects a stale or incomplete script before recording", (t) => {
  const root = mkdtempSync(join(tmpdir(), "feature-demo-narration-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const manifest = join(root, "voice.json");
  writeFileSync(manifest, JSON.stringify({
    voice: "Sound",
    chapters: [[{ text: "Старый текст.", file: "unused.wav" }]],
  }));
  assert.throws(() => loadNarrationManifest(scenario().chapters, manifest), /не соответствует тексту/);
  writeFileSync(manifest, JSON.stringify({ voice: "Sound", chapters: [[]] }));
  assert.throws(() => loadNarrationManifest(scenario().chapters, manifest), /все шаги/);
  writeFileSync(manifest, "null");
  assert.throws(() => loadNarrationManifest(scenario().chapters, manifest), /все главы/);
});

const ffmpegCheck = spawnSync("ffmpeg", ["-hide_banner", "-encoders"], { encoding: "utf8" });
const hasMediaTools = ffmpegCheck.status === 0 && ffmpegCheck.stdout.includes("libx264") &&
  spawnSync("ffprobe", ["-version"], { stdio: "ignore" }).status === 0;
const ffmpeg = (...args) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args], { stdio: ["ignore", "pipe", "pipe"] });

test("FFmpeg combines visible timed captions, optional voice and a seekable chapter index", {
  skip: hasMediaTools ? false : "FFmpeg/ffprobe with libx264 unavailable",
}, (t) => {
  const root = mkdtempSync(join(tmpdir(), "feature-demo-media-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const directory = join(root, "chapter-1");
  mkdirSync(directory);
  const recording = join(directory, "recording.mp4");
  ffmpeg("-f", "lavfi", "-i", "color=c=white:s=320x180:r=25:d=3", "-c:v", "libx264", recording);
  for (const [index, color] of ["red", "blue"].entries()) {
    ffmpeg("-f", "lavfi", "-i", `color=c=${color}:s=1280x128`, "-frames:v", "1",
      "-threads", "1", "-update", "1", join(directory, `caption-${index}.png`));
  }
  const voice = { path: join(root, "voice.aiff"), durationMs: 400 };
  ffmpeg("-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=0.4", "-c:a", "pcm_s16be", voice.path);
  const manifest = join(root, "voice.json");
  writeFileSync(manifest, JSON.stringify({
    voice: "Sound",
    chapters: [[{ text: scenario().chapters[0].steps[0].text, file: "voice.aiff" }]],
  }));
  const prepared = loadNarrationManifest(scenario().chapters, manifest);
  assert.equal(prepared.narration.voice, "Sound");
  assert.equal(prepared.narration.source, "prepared");
  assert.deepEqual(prepared.tracks, [[voice]]);
  const cues = [
    { startMs: 0, captionPath: join(directory, "caption-0.png"), voice },
    { startMs: 1000, captionPath: join(directory, "caption-1.png"), voice },
  ];
  const clip = encodeChapter({ recording, cues, durationMs: 2000, trimMs: 200, directory });
  const sampleCaption = (time) => ffmpeg("-ss", time, "-i", clip.path, "-vf",
    "format=rgb24,crop=1:1:640:780", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-");
  const red = sampleCaption("0.5");
  const blue = sampleCaption("1.5");
  assert.ok(red[0] > red[2] + 150, `first caption RGB: ${red}`);
  assert.ok(blue[2] > blue[0] + 150, `second caption RGB: ${blue}`);
  const movie = joinChapters({
    title: "Демо", directory: root, narration: { mode: "voice" },
    chapters: [
      { title: "Первая", storyIds: ["US1"], durationMs: clip.durationMs, relativePath: "chapter-1/chapter.mp4" },
      { title: "Вторая", storyIds: ["US2"], durationMs: clip.durationMs, relativePath: "chapter-1/chapter.mp4" },
    ],
  });
  const info = probeMedia(movie.path);
  assert.ok(info.streams.some((stream) => stream.codec_type === "audio"));
  assert.equal(movie.chapters.length, 2);
  assert.equal(movie.chapters[0].endMs, movie.chapters[1].startMs);
  assert.ok(Math.abs(movie.chapters[1].startMs - 2000) < 100);
  const silent = encodeChapter({ recording, cues: cues.map((cue) => ({ ...cue, voice: null })),
    durationMs: 2000, trimMs: 200, directory });
  assert.equal(probeMedia(silent.path).streams.some((stream) => stream.codec_type === "audio"), false);
});
