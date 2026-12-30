import type { Response } from "express";
import type { CreateLessonDto } from "../../types";
import type { AuthRequest } from "../../middleware/auth";
import { SchedulingConflictError } from "../../utils";
import { createScheduledLessons, notifyLessonsCreated } from "../../services/lessonCreation";
import { tryAttachCommissionToLessons } from "../../services/commission";
import { toLessonPaymentView } from "../../services/lessonsQuery";
import { validateLessonData } from "./validators";

export const createLesson = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.userId;
    const data: CreateLessonDto = req.body;

    const validation = validateLessonData(data);
    if (!validation.isValid) {
      return res.status(400).json({ error: validation.error });
    }

    const result = await createScheduledLessons(userId, data);
    if (!result) return res.status(404).json({ error: "Ученик не найден" });

    const { created, first, firstTaxExceptionSkipped } = result;
    const [lesson] = await tryAttachCommissionToLessons(userId, [
      toLessonPaymentView({ ...first, paymentAllocations: [] }),
    ]);
    res.status(201).json({
      lesson,
      ...(first.isRecurring && { message: `Создано ${created.length} регулярных уроков` }),
      ...(firstTaxExceptionSkipped && { firstTaxExceptionSkipped }),
    });
    notifyLessonsCreated(userId, created, first);
    return;
  } catch (error) {
    if (error instanceof SchedulingConflictError) {
      return res.status(400).json({ error: error.message });
    }
    console.error("Create lesson error:", error);
    return res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};
