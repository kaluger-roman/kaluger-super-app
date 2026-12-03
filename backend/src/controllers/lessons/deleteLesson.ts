import type { Response } from "express";
import type { AuthRequest } from "../../middleware/auth";
import { broadcastStudentLessonDeleted, deleteLessons } from "../../services";
import { LessonUpdateError } from "../../utils";

export const deleteLesson = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { deleteAllFuture } = req.body;
    const userId = req.user!.userId;

    const { deletedIds, studentUserId, isSeries } = await deleteLessons(
      userId,
      id,
      deleteAllFuture
    );

    res.json(
      isSeries
        ? {
            message: "Будущие регулярные уроки данной серии успешно удалены",
            deleted: deletedIds.length,
          }
        : { message: "Урок успешно удален" }
    );

    for (const lessonId of deletedIds) {
      void broadcastStudentLessonDeleted(lessonId, studentUserId);
    }
    return;
  } catch (error) {
    if (error instanceof LessonUpdateError)
      return res.status(error.statusCode).json({ error: error.message });
    console.error("Delete lesson error:", error);
    return res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};
