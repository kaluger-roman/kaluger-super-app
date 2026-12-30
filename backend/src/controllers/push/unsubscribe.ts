import type { Response } from "express";
import type { AuthRequest } from "../../middleware/auth";
import type { PushUnsubscribeDto } from "../../types";
import { removeTutorSubscription } from "../../services";
import { validateUnsubscribeData } from "./validators";

export const unsubscribe = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.userId;
    const data: PushUnsubscribeDto = req.body;

    if (!validateUnsubscribeData(data)) {
      return res.status(400).json({ error: "Некорректные данные подписки" });
    }

    const outcome = await removeTutorSubscription(userId, data);
    if (outcome === "kept") return res.json({ removed: false });
    if (outcome === "missing") return res.status(404).json({ error: "Подписка не найдена" });
    return res.json({
      message: "Подписка удалена",
      ...(data.reason === "inactive" && { removed: true }),
    });
  } catch (error) {
    console.error("Unsubscribe error:", error);
    return res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};
