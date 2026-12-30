import type { Response } from "express";
import type { PushUnsubscribeDto, StudentRequest } from "../../types";
import { removeStudentSubscription } from "../../services";
import { validateUnsubscribeData } from "../push/validators";

export const studentPushUnsubscribe = async (req: StudentRequest, res: Response) => {
  try {
    const studentUserId = req.studentUser?.studentUserId;
    if (!studentUserId) {
      return res.status(401).json({ error: "Не авторизован" });
    }

    const data: PushUnsubscribeDto | undefined = req.body;
    if (!validateUnsubscribeData(data)) {
      return res.status(400).json({ error: "Некорректные данные подписки" });
    }

    const { outcome } = await removeStudentSubscription(studentUserId, data);
    if (outcome === "kept")
      return res.status(409).json({ error: "Привязка устройства изменилась" });

    if (outcome === "missing") {
      return res.status(404).json({ error: "Подписка не найдена" });
    }

    return res.json({ message: "Подписка удалена" });
  } catch (error) {
    console.error("Student push unsubscribe error:", error);
    return res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};
