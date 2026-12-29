import type { Request, Response } from "express";
import { prisma } from "../../lib/prisma";
import { isNewsVideoFile, newsVideoExists, newsVideoPath } from "../../utils/newsVideo";

export const getNewsVideo = async (req: Request, res: Response): Promise<void> => {
  try {
    const file = req.params.file;
    if (!isNewsVideoFile(file) || !newsVideoExists(file)) {
      res.status(404).json({ error: "Видео не найдено" });
      return;
    }
    const news = await prisma.newsItem.findFirst({
      where: { videoFile: file },
      select: { id: true },
    });
    if (!news) {
      res.status(404).json({ error: "Видео не найдено" });
      return;
    }
    res.sendFile(newsVideoPath(file), { maxAge: "1h" });
  } catch (error) {
    console.error("Get news video error:", error);
    res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};
