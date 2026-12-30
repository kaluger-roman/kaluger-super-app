import type { Response } from "express";
import type { AuthRequest } from "../../middleware/auth";
import { updateReminderSettings as saveSettings } from "../../services/reminderSettings";
import type { ReminderSettingsDto } from "../../types";
import { validateSettingsData } from "./validators";

export const updateReminderSettings = async (req: AuthRequest, res: Response) => {
  try {
    const data: ReminderSettingsDto = req.body;
    const validation = validateSettingsData(data);
    if (!validation.isValid) {
      return res.status(400).json({ error: validation.error });
    }
    return res.json(await saveSettings(req.user!.userId, data));
  } catch (error) {
    console.error("Update reminder settings error:", error);
    return res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};
