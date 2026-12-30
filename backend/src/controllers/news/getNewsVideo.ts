import type { Request, Response } from "express";
import { pipeline } from "node:stream/promises";
import { openPublishedMedia } from "../../services/newsMedia";

export const serveNewsMedia =
  (kind: "image" | "video") =>
  async (req: Request, res: Response): Promise<void> => {
    try {
      const media = await openPublishedMedia(req.params.file, kind);
      if (!media) {
        res
          .status(404)
          .json({ error: kind === "video" ? "Видео не найдено" : "Изображение не найдено" });
        return;
      }
      const { handle, size, type } = media;
      try {
        let start = 0,
          end = size - 1;
        res.set("Cross-Origin-Resource-Policy", "cross-origin");
        if (kind === "video") {
          res.set("Accept-Ranges", "bytes");
          const ranges = req.range(size);
          if (ranges) {
            if (typeof ranges === "number" || ranges.type !== "bytes") {
              res
                .status(416)
                .set("Content-Range", "bytes */" + size)
                .end();
              return;
            }
            if (ranges.length === 1) {
              ({ start, end } = ranges[0]);
              res.status(206).set("Content-Range", "bytes " + start + "-" + end + "/" + size);
            }
          }
        }
        res
          .type(type)
          .set("Content-Length", String(end - start + 1))
          .set("Cache-Control", "no-store");
        if (req.method === "HEAD") res.end();
        else await pipeline(handle.createReadStream({ start, end, autoClose: false }), res);
      } finally {
        await handle.close();
      }
    } catch (error) {
      if (res.headersSent || res.destroyed) return;
      console.error("News media error:", error);
      res.status(500).json({ error: "Внутренняя ошибка сервера" });
    }
  };
export const getNewsVideo = serveNewsMedia("video");
