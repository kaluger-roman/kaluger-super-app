export const FRAME_WIDTH = 1280;
export const APP_HEIGHT = 720;
export const CAPTION_HEIGHT = 128;
export const VOICE_RATE = 150;
export const VOICE_LEAD_MS = 250;
export const ACTION_LEAD_MS = 850;
export const RESULT_HOLD_MS = 2200;

const isText = (value) => typeof value === "string" && value.trim().length > 0;
const isStoryId = (value) => typeof value === "string" && /^US[1-9]\d*$/.test(value);

export const storyIdsFromSpec = (spec) =>
  [...new Set([...spec.matchAll(/^#{2,6}\s+User Story\s+(\d+)\b/gim)].map((match) => `US${match[1]}`))];

export const validateScenario = (scenario, storyIds = [], { standalone = false } = {}) => {
  if (!isText(scenario?.title) || !Array.isArray(scenario.chapters) || !scenario.chapters.length) {
    throw new Error("Сценарий должен содержать title и хотя бы одну главу chapters.");
  }
  const covered = new Set();
  for (const chapter of scenario.chapters) {
    const chapterStories = chapter?.storyIds ?? (standalone ? [] : null);
    if (!isText(chapter?.title) || !Array.isArray(chapterStories) || (!standalone && !chapterStories.length) ||
        !chapterStories.every(isStoryId) || typeof chapter.prepare !== "function" ||
        !Array.isArray(chapter.steps) || !chapter.steps.length) {
      throw new Error("Глава должна содержать title, storyIds (US1, US2…), prepare и steps.");
    }
    if (chapter.viewport !== undefined) {
      const { width, height } = chapter.viewport ?? {};
      if (!Number.isInteger(width) || !Number.isInteger(height) || width < 240 || height < 240) {
        throw new Error(`Некорректный viewport главы «${chapter.title}».`);
      }
    }
    for (const step of chapter.steps) {
      if (!isText(step?.text) || typeof step.run !== "function") {
        throw new Error(`У каждого шага главы «${chapter.title}» нужны text и run.`);
      }
    }
    chapterStories.forEach((id) => covered.add(id));
  }
  const omitted = scenario.omitted ?? [];
  if (!Array.isArray(omitted) || omitted.some((entry) => !(isStoryId(entry?.storyId) || (standalone && isText(entry?.topic))) || !isText(entry.reason))) {
    throw new Error("Для пропущенных историй или вариантов укажите omitted: [{ storyId, reason }].");
  }
  omitted.forEach(({ storyId }) => { if (storyId) covered.add(storyId); });
  if (storyIds.length) {
    const missing = storyIds.filter((id) => !covered.has(id));
    const unknown = [...covered].filter((id) => !storyIds.includes(id));
    if (missing.length || unknown.length) {
      throw new Error(`Сверьте User Stories со спецификацией. Не учтены: ${missing.join(", ") || "—"}. Не найдены: ${unknown.join(", ") || "—"}.`);
    }
  }
  return scenario;
};

// Keep a caption on screen long enough both to read it and to hear the actual local speech.
export const minimumStepMs = (text, voiceDurationMs = 0) => {
  const words = text.trim().split(/\s+/).length;
  const readingMs = Math.ceil(words * 60_000 / VOICE_RATE) + 600;
  return Math.max(4000, readingMs, VOICE_LEAD_MS + voiceDurationMs + 600);
};

export const resultHoldMs = (text, voiceDurationMs, elapsedMs) =>
  Math.max(RESULT_HOLD_MS, minimumStepMs(text, voiceDurationMs) - elapsedMs);

export const formatTimecode = (milliseconds) => {
  const seconds = Math.floor(milliseconds / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const twoDigits = (value) => String(value).padStart(2, "0");
  return `${hours ? `${twoDigits(hours)}:` : ""}${twoDigits(minutes)}:${twoDigits(seconds % 60)}`;
};

const escapeMetadata = (value) => value.replace(/\r?\n/g, " ").replace(/[\\=;#]/g, "\\$&");

export const chapterMetadata = (title, chapters) => [
  ";FFMETADATA1",
  `title=${escapeMetadata(title)}`,
  ...chapters.flatMap(({ title: chapterTitle, startMs, endMs }) => [
    "[CHAPTER]",
    "TIMEBASE=1/1000",
    `START=${startMs}`,
    `END=${endMs}`,
    `title=${escapeMetadata(chapterTitle)}`,
  ]),
  "",
].join("\n");

const escapeHtml = (value) => value.replace(/[&<>"']/g, (character) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
})[character]);

export const renderPlayer = ({ title, chapters, omitted = [], durationMs, narration }) => `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)} — демо</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; background: #f5f7fa; color: #182233; font: 16px/1.5 system-ui, sans-serif; }
    main { max-width: 1440px; margin: auto; padding: 28px clamp(16px, 3vw, 40px); }
    h1 { margin: 0 0 8px; font-size: clamp(22px, 3vw, 32px); line-height: 1.2; }
    h2 { font-size: 18px; margin: 0 0 12px; }
    p { margin: 0 0 16px; }
    .info { color: #54627a; }
    .layout { display: grid; grid-template-columns: minmax(0, 3fr) minmax(230px, 1fr); align-items: start; gap: 20px; }
    video { display: block; width: 100%; background: #151d2b; border-radius: 12px; }
    nav { padding: 16px; border: 1px solid #dfe5ec; background: #fff; border-radius: 12px; }
    button { display: flex; align-items: flex-start; gap: 12px; width: 100%; padding: 12px 8px; border: 0; border-top: 1px solid #e8edf2; background: transparent; color: inherit; text-align: left; cursor: pointer; font: inherit; }
    button:hover, button[aria-current="true"] { background: #edf4ff; color: #174ca2; }
    button:focus-visible { outline: 2px solid #2563eb; outline-offset: -2px; }
    .time { font-variant-numeric: tabular-nums; color: #235aaf; font-weight: 600; }
    small { display: block; color: #54627a; margin-top: 3px; }
    .omitted { margin-top: 24px; }
    @media (max-width: 800px) { .layout { grid-template-columns: 1fr; } }
  </style>
</head>
<body>
<main>
  <h1>${escapeHtml(title)}</h1>
  <p class="info">${formatTimecode(durationMs)} · ${narration.mode === "voice" ? "Русская озвучка и субтитры" : "Субтитры"} · <a href="demo.mp4" download>Скачать MP4</a></p>
  <div class="layout">
    <video id="video" controls playsinline preload="metadata" src="demo.mp4"></video>
    <nav aria-label="Главы видео">
      <h2>Оглавление</h2>
      ${chapters.map((chapter) => `<button type="button" data-time="${chapter.startMs / 1000}"><span class="time">${formatTimecode(chapter.startMs)}</span><span>${escapeHtml(chapter.title)}${chapter.storyIds?.length ? `<small>${escapeHtml(chapter.storyIds.join(", "))}</small>` : ""}</span></button>`).join("\n      ")}
    </nav>
  </div>
  ${omitted.length ? `<section class="omitted"><h2>Что в демо не показано</h2><ul>${omitted.map((item) => `<li>${escapeHtml(item.storyId ?? item.topic)} — ${escapeHtml(item.reason)}</li>`).join("")}</ul></section>` : ""}
</main>
<script>
  const video = document.getElementById("video");
  const buttons = Array.from(document.querySelectorAll("button[data-time]"));
  buttons.forEach((button) => button.addEventListener("click", () => {
    video.currentTime = Number(button.dataset.time);
    video.play().catch(() => {});
  }));
  const updateChapter = () => {
    const active = buttons.findLast((button) => Number(button.dataset.time) <= video.currentTime);
    buttons.forEach((button) => button.setAttribute("aria-current", String(button === active)));
  };
  video.addEventListener("timeupdate", updateChapter);
  updateChapter();
</script>
</body>
</html>
`;
