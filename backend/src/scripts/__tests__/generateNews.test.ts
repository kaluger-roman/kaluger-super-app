import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateNews } from "../generateNews";
import {
  approveNews,
  previewNews,
  prepareMaterial,
  validateDraft,
  publicationDigest,
  pushDisposition,
} from "../../services/newsEditorial";

import { verifyNewsPlayback } from "../../services/newsMedia";

let mockRoot: string;
jest.mock("../../services/newsEditorial/newsEditorial.helpers", () => {
  const actual = jest.requireActual("../../services/newsEditorial/newsEditorial.helpers");
  return {
    ...actual,
    get backendRoot() {
      return mockRoot;
    },
  };
});
jest.mock("../../services/newsMedia/verifyPlayback", () => ({ verifyNewsPlayback: jest.fn() }));

const sample = {
  version: "2026-03-02-week",
  releaseDate: "2026-03-02",
  title: "Расписание",
  summary: "Проверьте свободные окна.",
  content: "**Неделя**\n\n- Откройте календарь.\n- Найдите время.",
  push: { title: "Расписание на неделю", body: "Выберите время нового урока." },
};
describe("editorial review", () => {
  let dir: string;
  const previous = process.env.NEWS_VIDEO_DIR;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "editorial-"));
    mockRoot = dir;
    jest.mocked(verifyNewsPlayback).mockReset().mockResolvedValue(undefined);
    process.env.NEWS_VIDEO_DIR = dir;
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    if (previous === undefined) delete process.env.NEWS_VIDEO_DIR;
    else process.env.NEWS_VIDEO_DIR = previous;
  });
  it("keeps the previous flags for editable drafts, prevents duplicate and unsafe writes", async () => {
    copyFileSync(join(__dirname, "../../__tests__/fixtures/video.mp4"), join(dir, "test.mp4"));
    const args = [
      "--version",
      "old",
      "--title",
      "Тест",
      "--content",
      "Полный текст",
      "--video",
      "test.mp4",
    ];
    const path = await generateNews(args);
    expect(JSON.parse(readFileSync(path, "utf8"))).toMatchObject({
      videoFile: "test.mp4",
      version: "old",
    });
    await expect(previewNews("old")).rejects.toThrow();
    await expect(generateNews(args)).rejects.toThrow(/существует/);
    for (const version of ["..", "../escape", "a/b", "a..b", "_unsafe", "a\\b", "bad\n"]) {
      await expect(generateNews(["--version", version, ...args.slice(2)])).rejects.toThrow();
    }
    const archive = join(dir, "prisma/news");
    mkdirSync(archive, { recursive: true });
    writeFileSync(join(archive, "other.json"), JSON.stringify({ version: "dup" }));
    await expect(generateNews(["--version", "dup", ...args.slice(2)])).rejects.toThrow(
      /существует/
    );
  });
  it("prepares an explicit historical correction at the original article address", async () => {
    const version = "2026-02-24-history";
    const archive = join(dir, "prisma/news");
    mkdirSync(archive, { recursive: true });
    writeFileSync(
      join(archive, version + ".json"),
      JSON.stringify({ version, id: "legacy-article" })
    );
    const input = join(dir, "update.json");
    writeFileSync(input, JSON.stringify({ ...sample, version, articleId: "legacy-article" }));
    await expect(generateNews(["--input", input])).rejects.toThrow("--update");
    await generateNews(["--input", input, "--update"]);
    expect((await previewNews(version)).package.url).toBe("/news/legacy-article");
  });

  it("enforces exact names, content, length, order and existing decodable media structure", async () => {
    const image = { file: "image.png", alt: "Неделя", caption: "Первая неделя" };
    expect(
      validateDraft({
        ...sample,
        summary: "🎁".repeat(220),
        push: { title: "Я".repeat(60), body: "Я".repeat(150) },
      }).title
    ).toBe(sample.title);
    for (const patch of [
      { summary: "Я".repeat(221) },
      { summary: "Раз. Два. Три." },
      { title: "Я".repeat(201) },
      { push: { ...sample.push, title: "Я".repeat(61) } },
      { push: { ...sample.push, body: "Я".repeat(151) } },
      { releaseDate: "2026-02-31" },
      { content: " **Заголовок** " },
      { url: "https://other.invalid" },
      { illustrations: [{ ...image, afterBlock: 4 }] },
      { illustrations: [image, { ...image, afterBlock: 1 }] },
      { cover: { ...image, alt: "" } },
      { illustrations: [{ ...image, caption: "" }] },
      { videoFile: "../bad.mp4" },
    ])
      expect(() => validateDraft({ ...sample, ...patch })).toThrow();
    await expect(prepareMaterial({ ...sample, videoFile: "missing.mp4" })).rejects.toThrow(
      /Видеофайл/
    );
    writeFileSync(join(dir, "image.png"), "bad");
    await expect(prepareMaterial({ ...sample, illustrations: [image] })).rejects.toThrow(
      /Изображение/
    );
  });
  it("binds two distinct choices and release to the exact preview, bytes and destination", async () => {
    const content = {
      ...sample,
      illustrations: [
        { file: "image.png", alt: "Неделя", caption: "Первая неделя", afterBlock: 2 },
      ],
    };
    const image = join(dir, "image.png");
    writeFileSync(
      image,
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAACXBIWXMAAAABAAAAAQBPJcTWAAAAGUlEQVR4nGNkYPjPQApgIUn1qIZRDUNKAwBsIAE94xryDgAAAABJRU5ErkJggg==",
        "base64"
      )
    );
    const input = join(dir, "input.json");
    writeFileSync(input, JSON.stringify(content));
    await expect(generateNews([`--input=${input}`, "--title=Другой заголовок"])).rejects.toThrow(
      "только --input"
    );
    await expect(generateNews(["--input", input, "--video=test.mp4"])).rejects.toThrow(
      "только --input"
    );
    const draft = await generateNews(["--input", input]);
    const version = sample.version;
    const review = await previewNews(version);
    expect(verifyNewsPlayback).toHaveBeenCalledWith("image.png");
    expect(review.package.url).toBe("/news/n-" + version);
    expect(review.preview).toContain(image);
    expect(review.preview.indexOf("Откройте")).toBeLessThan(review.preview.indexOf(image));
    expect(review.preview.indexOf(image)).toBeLessThan(review.preview.indexOf("Найдите"));
    expect(review.send).not.toBe(review.skip);
    expect(review.digest).not.toBe(review.send);
    expect(review.disposition).toBe("NO_DECISION");
    await expect(approveNews(version, "send", review.skip)).rejects.toThrow();
    const approved = await approveNews(version, "send", review.send);
    expect(approved.disposition).toBe("SEND");
    expect(approved.digest).not.toBe(review.digest);
    const changed = { ...approved.package, url: "/news/other" };
    expect(publicationDigest(changed)).not.toBe(approved.digest);
    expect(pushDisposition(changed)).toBe("STALE");
    for (const patch of [
      { push: { ...sample.push, title: "Новая тема" } },
      { content: sample.content + "!" },
      { illustrations: [{ ...content.illustrations[0], caption: "Другая подпись" }] },
    ]) {
      writeFileSync(draft, JSON.stringify({ ...content, ...patch }));
      expect((await previewNews(version)).disposition).toBe("STALE");
    }
    writeFileSync(draft, JSON.stringify(content));
    copyFileSync(join(__dirname, "../../__tests__/fixtures/other.png"), image);
    const current = await previewNews(version);
    expect(current.disposition).toBe("STALE");
    await expect(approveNews(version, "send", review.send)).rejects.toThrow();
    expect((await approveNews(version, "skip", current.skip)).disposition).toBe("SKIP");
  });
});
