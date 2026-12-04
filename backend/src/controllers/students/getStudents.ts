import type { Response } from "express";
import type { AuthRequest } from "../../middleware/auth";
import { prisma } from "../../lib/prisma";
import { tryAttachCommissionToStudents } from "../../services";
import { toTutorLessonTaxView, toTutorStudentTaxView } from "../../services/lessonTax";
import type { LessonTaxReadInput, StudentTaxReadInput } from "../../services/lessonTax";

const toStudentWithLessons = <T extends StudentTaxReadInput & { lessons: LessonTaxReadInput[] }>(
  student: T
) => ({
  ...toTutorStudentTaxView(student),
  lessons: student.lessons.map((lesson) => toTutorLessonTaxView(lesson, student)),
});

export const getStudents = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.userId;
    const { archived } = req.query;

    const archivedFilter = archived === "true";

    const students = await prisma.student.findMany({
      where: {
        tutorId: userId,
        archived: archivedFilter,
      },
      include: {
        lessons: {
          orderBy: { startTime: "desc" },
          take: 5,
        },
        studentUser: { select: { id: true } },
      },
      orderBy: { name: "asc" },
    });

    const studentsWithCommission = await tryAttachCommissionToStudents(userId!, students);
    return res.json({ students: studentsWithCommission.map(toStudentWithLessons) });
  } catch (error) {
    console.error("Get students error:", error);
    return res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};

export const getStudent = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const userId = req.user?.userId;

    const student = await prisma.student.findFirst({
      where: {
        id,
        tutorId: userId,
      },
      include: {
        lessons: {
          orderBy: { startTime: "desc" },
        },
        studentUser: { select: { id: true } },
      },
    });

    if (!student) {
      return res.status(404).json({ error: "Ученик не найден" });
    }

    const [studentWithCommission] = await tryAttachCommissionToStudents(userId!, [student]);

    return res.json({ student: toStudentWithLessons(studentWithCommission) });
  } catch (error) {
    console.error("Get student error:", error);
    return res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};
