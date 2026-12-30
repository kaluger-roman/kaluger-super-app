import type { Response } from "express";
import type { AuthRequest } from "../../middleware/auth";
import { listNews } from "../../services/news";

export const getNews = async (req: AuthRequest, res: Response) => {
  try {
    const { page, limit } = req.query;
    const requestedPage = typeof page === "string" && /^\d+$/.test(page) ? Number(page) : 1;
    const size =
      typeof limit === "string" && /^-?\d+$/.test(limit)
        ? Math.min(100, Math.max(1, Number(limit)))
        : 12;
    res.json(await listNews(req.user!.userId, requestedPage, size));
  } catch (error) {
    console.error("Get news error:", error);
    res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};
