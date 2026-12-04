import type { Response } from "express";
import type { CreateStudentDto } from "../../types";
import type { AuthRequest } from "../../middleware/auth";
import { prisma } from "../../lib/prisma";
import { tryAttachCommissionToStudents } from "../../services";
import { toTutorStudentTaxView } from "../../services/lessonTax";
import { handlePrismaError } from "../../utils/prismaErrorHandler";
import { normalizeCommissionAmount, validateCreateStudentDto } from "./validators";

export const createStudent = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.userId;
    const data: CreateStudentDto = req.body;

    // Validation
    const validationErrors = validateCreateStudentDto(data);
    if (validationErrors.length > 0) {
      return res.status(400).json({ error: validationErrors[0] });
    }

    const student = await prisma.student.create({
      data: {
        name: data.name,
        telegramNick: data.telegramNick || null,
        contactMethod: data.contactMethod,
        parentPhone: data.parentPhone || null,
        parentName: data.parentName || null,
        parentTelegramNick: data.parentTelegramNick || null,
        parentContactMethod: data.parentContactMethod || null,
        phone: data.phone,
        grade: data.grade,
        notes: data.notes,
        hourlyRate: data.hourlyRate,
        commissionAmount: normalizeCommissionAmount(data.commissionAmount),
        tutorId: userId!,
      },
    });

    const [studentWithCommission] = await tryAttachCommissionToStudents(userId!, [student]);

    return res.status(201).json({
      message: "Ученик успешно создан",
      student: toTutorStudentTaxView(studentWithCommission),
    });
  } catch (error) {
    console.error("Create student error:", error);

    if (handlePrismaError(error, res)) {
      return;
    }

    return res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};
