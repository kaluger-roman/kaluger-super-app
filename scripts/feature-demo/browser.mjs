import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import {
  ACTION_LEAD_MS, APP_HEIGHT, CAPTION_HEIGHT, FRAME_WIDTH, resultHoldMs,
} from "./presentation.mjs";

// Inject only into the recorded browser. The shadow DOM isolates the pointer from the app styles,
// and the whole overlay is transparent to clicks, including in dialogs.
const installCursor = () => {
  if (window !== window.top || window.__kalugerDemoCursor) return;
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647;";
  const shadow = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = `
    #pointer, #focus { position:fixed; pointer-events:none; box-sizing:border-box; display:none; }
    #pointer { width:32px; height:32px; margin:-16px 0 0 -16px; border:3px solid #1177e8;
      border-radius:50%; background:rgba(38,142,255,.2); box-shadow:0 0 0 2px white;
      transition:left 220ms ease-out, top 220ms ease-out, transform 150ms ease, background 150ms ease; }
    #pointer::after { content:""; position:absolute; width:4px; height:4px; border-radius:50%;
      background:#095abc; top:11px; left:11px; }
    #focus { border:2px solid #1177e8; border-radius:8px; box-shadow:0 0 0 2px rgba(255,255,255,.9); }
  `;
  const pointer = document.createElement("div");
  pointer.id = "pointer";
  const focus = document.createElement("div");
  focus.id = "focus";
  shadow.append(style, focus, pointer);
  const mount = () => document.documentElement.append(host);
  if (document.documentElement) mount();
  else document.addEventListener("DOMContentLoaded", mount, { once: true });

  const move = (x, y) => {
    pointer.style.display = "block";
    pointer.style.left = `${x}px`;
    pointer.style.top = `${y}px`;
  };
  document.addEventListener("pointermove", (event) => move(event.clientX, event.clientY), true);
  document.addEventListener("pointerdown", (event) => {
    move(event.clientX, event.clientY);
    pointer.style.transform = "scale(1.35)";
    pointer.style.background = "rgba(38,142,255,.4)";
    setTimeout(() => {
      pointer.style.transform = "";
      pointer.style.background = "";
    }, 220);
  }, true);
  window.__kalugerDemoCursor = {
    move,
    highlight: ({ x, y, width, height }) => {
      Object.assign(focus.style, {
        display: "block",
        left: `${x - 3}px`,
        top: `${y - 3}px`,
        width: `${width + 6}px`,
        height: `${height + 6}px`,
      });
    },
    clear: (hidePointer) => {
      focus.style.display = "none";
      if (hidePointer) pointer.style.display = "none";
    },
  };
};

const clearFocus = (page, hidePointer = false) =>
  page.evaluate((hide) => window.__kalugerDemoCursor?.clear(hide), hidePointer);

const createActions = (page) => {
  const pointAt = async (locator, interact) => {
    await locator.waitFor({ state: "visible" });
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    const viewport = page.viewportSize();
    if (!box || !viewport) throw new Error("Не удалось подсветить элемент на экране.");
    const x = Math.max(box.x, 0);
    const y = Math.max(box.y, 0);
    const width = Math.min(box.x + box.width, viewport.width) - x;
    const height = Math.min(box.y + box.height, viewport.height) - y;
    if (width <= 0 || height <= 0) throw new Error("Элемент находится за пределами экрана.");
    const center = { x: x + width / 2, y: y + height / 2 };
    // On a result, keep the focus outline while pointing beside it, so small values remain readable.
    // The real mouse stays still to preserve hover-dependent UI such as tooltips.
    const resultPoints = [
      { x: x + width + 20, y: center.y },
      { x: x - 20, y: center.y },
      { x: center.x, y: y + height + 20 },
      { x: center.x, y: y - 20 },
    ];
    const point = interact ? center : resultPoints.find(({ x, y }) =>
      x >= 18 && x <= viewport.width - 18 && y >= 18 && y <= viewport.height - 18);
    if (interact) await page.mouse.move(center.x, center.y, { steps: 16 });
    await page.evaluate(({ point, box }) => {
      if (point) window.__kalugerDemoCursor?.move(point.x, point.y);
      else window.__kalugerDemoCursor?.clear(true);
      window.__kalugerDemoCursor?.highlight(box);
    }, { point, box: { x, y, width, height } });
    await wait(650);
  };
  return {
    show: (locator) => pointAt(locator, false),
    click: async (locator, options) => {
      await pointAt(locator, true);
      await locator.click(options);
      await wait(350);
      await clearFocus(page);
      await wait(500);
    },
    fill: async (locator, value) => {
      await pointAt(locator, true);
      await locator.fill(value);
      await wait(700);
      await clearFocus(page);
    },
  };
};

export const renderCaptions = async (browser, chapters, directories) => {
  const context = await browser.newContext({
    viewport: { width: FRAME_WIDTH, height: CAPTION_HEIGHT },
    deviceScaleFactor: 1,
  });
  try {
    const page = await context.newPage();
    await page.setContent(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><style>
      * { box-sizing:border-box; }
      body { margin:0; background:#151d2b; color:#f8fafc; font-family:Arial,sans-serif; }
      main { height:100vh; display:flex; flex-direction:column; justify-content:center;
        padding:8px 36px; border-top:3px solid #3b82f6; }
      h1 { margin:0 0 5px; font-size:17px; line-height:21px; color:#9cc8ff;
        white-space:nowrap; overflow:hidden; text-overflow:ellipsis; flex:none; }
      p { margin:0; font-size:26px; line-height:30px; overflow-wrap:anywhere; }
      </style></head><body><main><h1></h1><p></p></main></body></html>`);
    const paths = [];
    for (const [chapterIndex, chapter] of chapters.entries()) {
      const chapterPaths = [];
      for (const [index, step] of chapter.steps.entries()) {
        const fits = await page.evaluate(({ title, text }) => {
          document.querySelector("h1").textContent = title;
          const caption = document.querySelector("p");
          caption.textContent = text;
          const rect = caption.getBoundingClientRect();
          return rect.top >= 0 && rect.bottom <= window.innerHeight - 4;
        }, { title: chapter.title, text: step.text });
        if (!fits) throw new Error(`Сократите текст субтитров в главе «${chapter.title}», шаг ${index + 1}.`);
        const path = join(directories[chapterIndex], `caption-${index}.png`);
        await page.screenshot({ path });
        chapterPaths.push(path);
      }
      paths.push(chapterPaths);
    }
    return paths;
  } finally {
    await context.close();
  }
};

export const recordChapter = async ({ browser, baseURL, expect, chapter, directory, voiceTracks, captionPaths }) => {
  const viewport = chapter.viewport ?? (chapter.mobile
    ? { width: 390, height: 844 }
    : { width: FRAME_WIDTH, height: APP_HEIGHT });
  // A portrait viewport stays a portrait during recording and is fitted into the common video size later.
  const context = await browser.newContext({
    baseURL,
    viewport,
    deviceScaleFactor: 1,
    locale: "ru-RU",
    isMobile: chapter.mobile === true,
    hasTouch: chapter.mobile === true,
    recordVideo: { dir: directory, size: viewport },
  });
  try {
    await context.addInitScript(installCursor);
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    page.setDefaultNavigationTimeout(30_000);
    const recording = await page.video().path();
    const recordingStart = performance.now();
    const environment = { browser, context, page, expect, baseURL };
    let foreignPage;
    page.on("framenavigated", (frame) => {
      if (frame !== page.mainFrame() || frame.url() === "about:blank") return;
      if (new URL(frame.url()).origin !== new URL(baseURL).origin) foreignPage = frame.url();
    });
    const checkPage = () => {
      if (foreignPage || new URL(page.url()).origin !== new URL(baseURL).origin) {
        throw new Error("Глава должна показывать страницу локального QA-стенда.");
      }
    };
    await chapter.prepare(environment);
    checkPage();
    await page.evaluate(installCursor);
    await clearFocus(page, true);
    // Login, seeding and initial navigation are cut out. Leave a margin of stable app frames
    // before the first narrated step to account for the recorder's initial frame timing.
    await wait(1000);
    const chapterStart = performance.now();
    const trimMs = Math.round(chapterStart - recordingStart);
    const actions = createActions(page);
    const cues = [];
    for (const [index, step] of chapter.steps.entries()) {
      const startMs = index === 0 ? 0 : Math.round(performance.now() - chapterStart);
      await clearFocus(page);
      // Allow the viewer to read the next caption before the pointer moves.
      await wait(ACTION_LEAD_MS);
      await step.run({ ...environment, ...actions });
      checkPage();
      const elapsedMs = performance.now() - chapterStart - startMs;
      // The visible result always gets its own hold, even if the explanation has already finished.
      await wait(resultHoldMs(step.text, voiceTracks[index]?.durationMs, elapsedMs));
      cues.push({ startMs, voice: voiceTracks[index], captionPath: captionPaths[index] });
    }
    const durationMs = Math.round(performance.now() - chapterStart);
    return { recording, cues, durationMs, trimMs };
  } finally {
    // Playwright finalizes the .webm on context close.
    await context.close();
  }
};
