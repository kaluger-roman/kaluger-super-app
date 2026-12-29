import type { Response } from "express";
import type { AuthRequest } from "../../middleware/auth";
import { loadCancellationInfo } from "../../services/lessonUpdate";
import { LessonUpdateError } from "../../utils";

export const getLessonCancellationInfo = async (req: AuthRequest, res: Response) => {
  try {
    const cancellationInfo = await loadCancellationInfo(req.user!.userId, req.params.id);
    return res.json({ cancellationInfo });
  } catch (error) {
    if (error instanceof LessonUpdateError)
      return res.status(error.statusCode).json({ error: error.message });
    console.error("Get cancellation info error:", error);
    return res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};
