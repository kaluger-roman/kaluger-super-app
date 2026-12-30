import type { Response } from "express";
import type { AuthRequest } from "../../middleware/auth";
import { getReminderSettings as loadSettings } from "../../services/reminderSettings";

export const getReminderSettings = async (req: AuthRequest, res: Response) => {
  try {
    res.json(await loadSettings(req.user!.userId));
  } catch (error) {
    console.error("Get reminder settings error:", error);
    res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};
