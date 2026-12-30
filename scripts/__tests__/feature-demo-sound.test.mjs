import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSoundTakes, checkDemoReview, loadOrCreateSoundPlan, packSound, parseSoundArgs, soundCuts } from "../feature-demo-sound.mjs";
import { loadNarrationManifest } from "../feature-demo/media.mjs";

const chapter = (...texts) => ({ steps: texts.map((text) => ({ text })) });

test("Sound planning and packing accept the standalone overview directory flag", () => {
  assert.deepEqual(parseSoundArgs(["plan", "--slug", "overview", "--standalone"]), {
    command: "plan", slug: "overview", standalone: true, takes: [],
  });
  assert.equal(parseSoundArgs(["pack", "--standalone", "--slug", "overview", "--take", "sample.wav"]).standalone, true);
  assert.throws(() => parseSoundArgs(["plan", "--standalone", "--slug", "../other"]));
});

test("a short demo uses one Sound take with the exact script and explicit quiet gaps", () => {
  const chapters = [chapter("Откроем урок.", "Выберем возврат."), chapter("Проверим итог.")];
  const [take] = buildSoundTakes(chapters);
  assert.equal(buildSoundTakes(chapters).length, 1);
  assert.deepEqual(take.transcript.map(({ text }) => text), ["Откроем урок.", "Выберем возврат.", "Проверим итог."]);
  assert.deepEqual(take.steps, [
    { chapterIndex: 0, stepIndex: 0 }, { chapterIndex: 0, stepIndex: 1 }, { chapterIndex: 1, stepIndex: 0 },
  ]);
  assert.equal(take.transcript[0].start, 0.6);
  assert.equal(Math.round((take.transcript[1].start - take.transcript[0].end) * 1000), 1200);
  assert.ok(take.seconds > take.transcript.at(-1).end);
});

test("new demo plans leave more time for pronunciation and reuse existing plans", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "feature-demo-sound-pace-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const phrases = [
    "Теперь возврат оплаты можно зафиксировать прямо в карточке урока. Откроем оплаченный урок Анны.",
    "Нажмём «Возврат». По умолчанию подставлена вся доступная сумма — две тысячи рублей.",
  ];
  const chapters = [chapter(...phrases, ...phrases, ...phrases, ...phrases)];
  const legacy = buildSoundTakes(chapters, { speechRate: 140, shortTakeLimitMs: 60_000 });
  const current = buildSoundTakes(chapters);
  assert.equal(legacy.length, 1);
  assert.equal(current.length, 1);
  assert.ok(current[0].seconds > legacy[0].seconds);
  assert.ok(current[0].seconds <= 70);
  assert.ok(current[0].transcript[0].end > legacy[0].transcript[0].end);
  const path = join(directory, "plan.json");
  const oldPlan = { version: 1, textHash: "text", voiceHash: "voice", takes: legacy };
  writeFileSync(path, JSON.stringify(oldPlan));
  assert.deepEqual(loadOrCreateSoundPlan(path, chapters, "text", "voice"), oldPlan);
  assert.throws(() => loadOrCreateSoundPlan(path, chapters, "changed", "voice"), /отличается/);
  assert.deepEqual(loadOrCreateSoundPlan(join(directory, "new.json"), chapters, "text", "voice").takes, current);
  const longLine = [chapter(Array(115).fill("слово").join(" "))];
  const saved = { ...oldPlan, takes: buildSoundTakes(longLine, { speechRate: 140, shortTakeLimitMs: 60_000 }) };
  writeFileSync(path, JSON.stringify(saved));
  assert.throws(() => buildSoundTakes(longLine), /Сократите/);
  assert.deepEqual(loadOrCreateSoundPlan(path, longLine, "text", "voice"), saved);
});

test("long demos use short independent takes and keep every phrase exactly once", () => {
  const phrases = Array.from({ length: 18 }, (_, index) =>
    `Шаг ${index + 1}. Преподаватель открывает карточку ученика, проверяет детали урока и сохраняет изменения в расписании.`);
  const takes = buildSoundTakes([chapter(...phrases)]);
  assert.ok(takes.length > 1);
  assert.ok(takes.every((take) => take.seconds <= 24));
  assert.deepEqual(takes.flatMap((take) => take.transcript.map(({ text }) => text)), phrases);
});

test("phrase boundaries are cut in real silence rather than at an estimated word boundary", () => {
  const [take] = buildSoundTakes([chapter("Откроем урок.", "Выберем возврат.")]);
  const cuts = soundCuts(take, [
    { startMs: 0, endMs: 610 },
    { startMs: 2210, endMs: 3410 },
    { startMs: 5010, endMs: 5700 },
  ], 5700);
  assert.deepEqual(cuts, [{ startMs: 480, endMs: 2390 }, { startMs: 3280, endMs: 5190 }]);
  assert.throws(() => soundCuts(take, [], 5700), /пауза между репликами/);
});

test("Sound planning requires the reviewed script and evidence for the current source", (t) => {
  const root = mkdtempSync(join(tmpdir(), "feature-demo-review-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const videoPath = join(root, "preview.mp4");
  writeFileSync(videoPath, "fixture");
  const review = { status: "passed", model: "gpt-6.1-terra", effort: "high", scenarioHash: "scenario" };
  const evidence = { scenarioHash: "scenario", sourceHash: "source", narration: { mode: "captions-only" }, videoPath };
  assert.doesNotThrow(() => checkDemoReview(review, evidence, "scenario", "source"));
  assert.throws(() => checkDemoReview({ ...review, effort: "xhigh" }, evidence, "scenario", "source"), /Terra High/);
  assert.throws(() => checkDemoReview(review, evidence, "changed", "source"), /Terra High/);
  assert.throws(() => checkDemoReview(review, evidence, "scenario", "changed"), /Terra High/);
  assert.throws(() => checkDemoReview(review, { ...evidence, narration: { mode: "voice" } }, "scenario", "source"), /Terra High/);
});

const hasFfmpeg = ["ffmpeg", "ffprobe"].every((tool) => spawnSync(tool, ["-version"], { stdio: "ignore" }).status === 0);

test("a rendered Sound take is cut into reusable audio files with a matching manifest", {
  skip: hasFfmpeg ? false : "FFmpeg/ffprobe unavailable",
}, (t) => {
  const directory = mkdtempSync(join(tmpdir(), "feature-demo-sound-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const scenario = { chapters: [chapter("Откроем урок.", "Выберем возврат.")] };
  const takes = buildSoundTakes(scenario.chapters);
  const [take] = takes;
  const source = join(directory, "take.wav");
  const args = take.transcript.flatMap((row, index) => [
    "-f", "lavfi", "-i", `sine=frequency=${440 + index * 100}:sample_rate=48000:duration=${row.end - row.start}`,
  ]);
  const filters = take.transcript.map((row, index) => `[${index}:a]adelay=${Math.round(row.start * 1000)}[a${index}]`);
  filters.push("[a0][a1]amix=inputs=2:normalize=0,apad[out]");
  execFileSync("ffmpeg", ["-v", "error", ...args, "-filter_complex", filters.join(";"),
    "-map", "[out]", "-t", String(take.seconds), "-c:a", "pcm_s16le", source], { stdio: "pipe" });
  const manifestPath = packSound({ scenario, plan: { takes, textHash: "text", voiceHash: "voice" }, directory }, [source]);
  const { narration, tracks } = loadNarrationManifest(scenario.chapters, manifestPath);
  assert.equal(narration.mode, "voice");
  assert.equal(tracks[0].length, 2);
  assert.ok(tracks[0].every((track) => track.durationMs >= 1600 && track.durationMs < 2300));
});
