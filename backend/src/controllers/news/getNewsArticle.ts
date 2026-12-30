import type { Response } from "express";
import type { AuthRequest } from "../../middleware/auth";
import { findArticle } from "../../services/news";

export const getNewsArticle = async (req: AuthRequest, res: Response) => {
  try {
    const article = await findArticle(req.user!.userId, req.params.id);
    if (!article) return res.status(404).json({ error: "Новость не найдена" });
    return res.json(article);
  } catch (error) {
    console.error("Get article error:", error);
    return res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};
