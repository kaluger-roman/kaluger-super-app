import type { Response } from "express";
import type { AuthRequest } from "../../middleware/auth";
import { prisma } from "../../lib/prisma";
import { tryAttachCommissionToStudents } from "../../services";
import { toTutorStudentTaxView } from "../../services/lessonTax";
import { archiveStudentWithFutureLessons } from "../../services/students";

export const archiveStudent = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { archiveReason, archiveComment } = req.body;
    const userId = req.user!.userId;
    const result = await archiveStudentWithFutureLessons(userId, id, archiveReason, archiveComment);

    if (!result) return res.status(404).json({ error: "Ученик не найден" });
    const [studentWithCommission] = await tryAttachCommissionToStudents(userId, [result]);

    return res.json({ student: toTutorStudentTaxView(studentWithCommission) });
  } catch (error) {
    console.error("Archive student error:", error);
    return res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};

export const unarchiveStudent = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const userId = req.user?.userId;

    const existingStudent = await prisma.student.findFirst({
      where: { id, tutorId: userId },
    });

    if (!existingStudent) {
      return res.status(404).json({ error: "Ученик не найден" });
    }

    const student = await prisma.student.update({
      where: { id },
      data: {
        archived: false,
        archivedAt: null,
        archiveReason: null,
        archiveComment: null,
      },
    });

    const [studentWithCommission] = await tryAttachCommissionToStudents(userId!, [student]);

    return res.json({ student: toTutorStudentTaxView(studentWithCommission) });
  } catch (error) {
    console.error("Unarchive student error:", error);
    return res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};
