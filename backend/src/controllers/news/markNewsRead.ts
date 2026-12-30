import type { Response } from "express";
import type { AuthRequest } from "../../middleware/auth";
import { readAllArticles, readArticle } from "../../services/news";

export const markNewsRead = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.userId;
    if (req.params.id) {
      if (!(await readArticle(userId, req.params.id)))
        return res.status(404).json({ error: "Новость не найдена" });
      return res.json({ message: "Новость отмечена как прочитанная" });
    }
    if (req.body?.all !== true)
      return res.status(400).json({ error: "Подтвердите отметку всех новостей" });
    await readAllArticles(userId);
    return res.json({ message: "Новости отмечены как прочитанные" });
  } catch (error) {
    console.error("Mark news read error:", error);
    return res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};
