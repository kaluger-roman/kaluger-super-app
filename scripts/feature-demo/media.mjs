import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import {
  APP_HEIGHT, CAPTION_HEIGHT, FRAME_WIDTH, VOICE_LEAD_MS, VOICE_RATE, chapterMetadata,
} from "./presentation.mjs";

const seconds = (milliseconds) => (milliseconds / 1000).toFixed(3);

const run = (binary, args) => {
  try {
    return execFileSync(binary, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 8 * 1024 * 1024,
    });
  } catch (error) {
    const detail = error.stderr?.trim() || (error.code === "ENOENT" ? "команда не найдена" : error.message);
    throw new Error(`${binary}: ${detail.slice(-3000)}`);
  }
};

export const checkMediaTools = () => {
  const encoders = run("ffmpeg", ["-hide_banner", "-encoders"]);
  if (!/\blibx264\b/.test(encoders)) throw new Error("Для MP4 необходим FFmpeg с кодеком libx264.");
  run("ffprobe", ["-version"]);
};

export const probeMedia = (path) => JSON.parse(run("ffprobe", [
  "-v", "error", "-show_format", "-show_streams", "-show_chapters", "-of", "json", path,
]));

const mediaDurationMs = (media) => {
  const duration = Math.round(Number(media.format?.duration) * 1000);
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("Не удалось измерить длительность медиа.");
  return duration;
};

export const loadNarrationManifest = (chapters, manifestPath) => {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (typeof manifest?.voice !== "string" || !manifest.voice.trim() ||
      !Array.isArray(manifest.chapters) || manifest.chapters.length !== chapters.length) {
    throw new Error("В готовой озвучке должны быть указаны voice и все главы сценария.");
  }
  const tracks = chapters.map((chapter, chapterIndex) => {
    const entries = manifest.chapters[chapterIndex];
    if (!Array.isArray(entries) || entries.length !== chapter.steps.length) {
      throw new Error(`Озвучка главы «${chapter.title}» должна содержать все шаги.`);
    }
    return chapter.steps.map((step, index) => {
      const entry = entries[index];
      if (entry?.text !== step.text || typeof entry.file !== "string" || !entry.file.trim()) {
        throw new Error(`Готовая озвучка не соответствует тексту главы «${chapter.title}», шаг ${index + 1}.`);
      }
      const path = resolve(dirname(manifestPath), entry.file);
      const media = probeMedia(path);
      if (!media.streams?.some((stream) => stream.codec_type === "audio")) {
        throw new Error(`В файле ${basename(path)} отсутствует аудиодорожка.`);
      }
      return { path, durationMs: mediaDurationMs(media) };
    });
  });
  return {
    narration: { mode: "voice", voice: manifest.voice, source: "prepared", manifestPath: resolve(manifestPath) },
    tracks,
  };
};

export const prepareNarration = (chapters, directory, { silent = false, voice = "Milena", "narration-manifest": manifestPath } = {}) => {
  if (manifestPath) return loadNarrationManifest(chapters, manifestPath);
  const captionsOnly = (reason) => ({
    narration: { mode: "captions-only", reason },
    tracks: chapters.map((chapter) => chapter.steps.map(() => null)),
  });
  if (silent) return captionsOnly("Озвучка отключена при запуске.");
  try {
    const tracks = chapters.map((chapter, chapterIndex) => chapter.steps.map((step, stepIndex) => {
      const stem = join(directory, `voice-${chapterIndex}-${stepIndex}`);
      writeFileSync(`${stem}.txt`, step.text, "utf8");
      const path = `${stem}.aiff`;
      run("say", ["-v", voice, "-r", String(VOICE_RATE), "-f", `${stem}.txt`, "-o", path]);
      const media = probeMedia(path);
      if (!media.streams?.some((stream) => stream.codec_type === "audio")) {
        throw new Error("Локальная озвучка не содержит аудиодорожки.");
      }
      return { path, durationMs: mediaDurationMs(media) };
    }));
    return { narration: { mode: "voice", voice, wordsPerMinute: VOICE_RATE }, tracks };
  } catch (error) {
    return captionsOnly(`Не удалось создать озвучку ${voice}. ${error.message}`);
  }
};

const captionPlaylist = (cues, durationMs) => {
  const lines = ["ffconcat version 1.0"];
  for (const [index, cue] of cues.entries()) {
    const endMs = cues[index + 1]?.startMs ?? durationMs;
    lines.push(`file '${basename(cue.captionPath)}'`, `duration ${seconds(endMs - cue.startMs)}`);
  }
  // The concat demuxer needs one last frame at the end of the final image's duration.
  lines.push(`file '${basename(cues.at(-1).captionPath)}'`, "");
  return lines.join("\n");
};

export const encodeChapter = ({ recording, cues, durationMs, trimMs, directory }) => {
  const rawMedia = probeMedia(recording);
  // A small tolerance accounts for the recorder's frame interval at the cut.
  if (mediaDurationMs(rawMedia) + 600 < trimMs + durationMs) {
    throw new Error("Запись браузера короче рассчитанной главы. Повторите запись.");
  }
  const playlist = join(directory, "captions.ffconcat");
  writeFileSync(playlist, captionPlaylist(cues, durationMs), "utf8");

  const voicedCues = cues.filter((cue) => cue.voice);
  const inputs = [
    "-i", recording, "-f", "concat", "-safe", "1", "-i", playlist,
    ...voicedCues.flatMap((cue) => ["-i", cue.voice.path]),
  ];
  // Render the captions in a separate band outside the browser image. FFmpeg needs no libass or fonts.
  const filters = [
    `[0:v]trim=start=${seconds(trimMs)},setpts=PTS-STARTPTS,scale=${FRAME_WIDTH}:${APP_HEIGHT}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${FRAME_WIDTH}:${APP_HEIGHT}:(ow-iw)/2:(oh-ih)/2:color=0x101828,fps=25,tpad=stop_mode=clone:stop_duration=0.6,pad=${FRAME_WIDTH}:${APP_HEIGHT + CAPTION_HEIGHT}:0:0:color=0x151d2b[app]`,
    "[1:v]setpts=PTS-STARTPTS[captions]",
    `[app][captions]overlay=0:${APP_HEIGHT}:eof_action=repeat[v]`,
  ];
  for (const [index, cue] of voicedCues.entries()) {
    filters.push(`[${2 + index}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=mono,adelay=${cue.startMs + VOICE_LEAD_MS}:all=1[a${index}]`);
  }
  if (voicedCues.length) {
    const audioLabels = voicedCues.map((_, index) => `[a${index}]`).join("");
    filters.push(`${audioLabels}amix=inputs=${voicedCues.length}:duration=longest:normalize=0,apad[audio]`);
  }
  const audioOutput = voicedCues.length ? [
    "-map", "[audio]", "-c:a", "aac", "-b:a", "96k", "-ar", "48000", "-ac", "1",
  ] : ["-an"];
  const path = join(directory, "chapter.mp4");
  run("ffmpeg", [
    "-v", "error", "-y", ...inputs,
    "-filter_complex", filters.join(";"), "-map", "[v]", ...audioOutput,
    "-t", seconds(durationMs), "-c:v", "libx264", "-preset", "veryfast", "-crf", "19",
    "-pix_fmt", "yuv420p", "-threads", "4", "-movflags", "+faststart", path,
  ]);
  return { path, durationMs: mediaDurationMs(probeMedia(path)) };
};

export const joinChapters = ({ title, chapters, directory, narration }) => {
  let endMs = 0;
  const timeline = chapters.map((chapter) => {
    const startMs = endMs;
    endMs += chapter.durationMs;
    return { title: chapter.title, storyIds: chapter.storyIds, startMs, endMs };
  });
  const playlist = join(directory, "chapters.ffconcat");
  // Each chapter lives in a generated directory with a controlled, relative path.
  writeFileSync(playlist, [
    "ffconcat version 1.0",
    ...chapters.map((chapter) => `file '${chapter.relativePath}'`),
    "",
  ].join("\n"), "utf8");
  const metadata = join(directory, "chapters.ffmetadata");
  writeFileSync(metadata, chapterMetadata(title, timeline), "utf8");
  const path = join(directory, "demo.mp4");
  run("ffmpeg", [
    "-v", "error", "-y", "-f", "concat", "-safe", "1", "-i", playlist,
    "-f", "ffmetadata", "-i", metadata, "-map", "0:v:0", "-map", "0:a:0?",
    "-map_metadata", "1", "-map_chapters", "1", "-c", "copy", "-movflags", "+faststart", path,
  ]);
  const media = probeMedia(path);
  if (!media.streams?.some((stream) => stream.codec_type === "video") ||
      (narration.mode === "voice" && !media.streams.some((stream) => stream.codec_type === "audio")) ||
      media.chapters?.length !== timeline.length) {
    throw new Error("В собранном MP4 отсутствует видео, ожидаемая озвучка или оглавление.");
  }
  return {
    path,
    durationMs: mediaDurationMs(media),
    chapters: timeline.map((chapter, index) => ({
      ...chapter,
      startMs: Math.round(Number(media.chapters[index].start_time) * 1000),
      endMs: Math.round(Number(media.chapters[index].end_time) * 1000),
    })),
  };
};
