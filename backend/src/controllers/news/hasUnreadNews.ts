import type { Response } from "express";
import type { AuthRequest } from "../../middleware/auth";
import { hasUnreadArticles } from "../../services/news";

export const hasUnreadNews = async (req: AuthRequest, res: Response) => {
  try {
    return res.json({ hasUnread: await hasUnreadArticles(req.user!.userId) });
  } catch (error) {
    console.error("Has unread news error:", error);
    return res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};
