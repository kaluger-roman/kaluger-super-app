import type { Response } from "express";
import type { AuthRequest } from "../../middleware/auth";
import { deleteStudentWithLessons } from "../../services/students";

export const deleteStudent = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const tutorId = req.user!.userId;
    const result = await deleteStudentWithLessons(tutorId, id);

    if (result.count === 0) {
      return res.status(404).json({ error: "Ученик не найден" });
    }

    return res.json({ message: "Ученик успешно удален" });
  } catch (error) {
    console.error("Delete student error:", error);
    return res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};
