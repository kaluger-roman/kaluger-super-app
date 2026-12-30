import type { Response } from "express";
import type { AuthRequest } from "../../middleware/auth";
import {
  LESSON_STUDENT_INCLUDE,
  LESSON_PAYMENT_INCLUDE,
  toLessonPaymentView,
  tryAttachCommissionToLessons,
  buildLessonsWhere,
  buildPaymentDateRange,
  fetchLessonsPage,
  parseLessonsPagination,
  parseLessonsQuery,
} from "../../services";
import { withPaymentSnapshot } from "../../services/paymentLedger";

export const getLessons = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.userId;
    const params = parseLessonsQuery(req.query);

    if (
      params.onlyUnpaid !== "true" &&
      params.paymentDateFrom &&
      params.paymentDateTo &&
      new Date(params.paymentDateFrom) > new Date(params.paymentDateTo)
    ) {
      return res
        .status(400)
        .json({ error: "Дата начала оплаты не может быть позже даты окончания" });
    }

    const isWeekly = params.weekly === "true";
    const pagination =
      isWeekly || params.noPagination === "true" ? null : parseLessonsPagination(params);

    const { lessons, total, paymentsSummary } = await fetchLessonsPage(
      buildLessonsWhere(userId, params),
      {
        tutorId: userId,
        orderAsc: params.upcoming === "true" || isWeekly,
        pagination,
        onlyUnpaid: params.onlyUnpaid === "true",
        paymentDateRange: buildPaymentDateRange(params),
      }
    );

    return res.json({
      lessons,
      pagination: pagination
        ? {
            total,
            page: pagination.page,
            limit: pagination.limit,
            totalPages: Math.ceil(total / pagination.limit),
          }
        : undefined,
      ...(paymentsSummary && { paymentsSummary }),
    });
  } catch (error) {
    console.error("Get lessons error:", error);
    return res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};

export const getLesson = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const userId = req.user?.userId;

    const lesson = await withPaymentSnapshot((tx) =>
      tx.lesson.findFirst({
        where: {
          id,
          tutorId: userId,
        },
        include: { ...LESSON_STUDENT_INCLUDE, ...LESSON_PAYMENT_INCLUDE },
      })
    );

    if (!lesson) {
      return res.status(404).json({ error: "Урок не найден" });
    }

    const [lessonWithCommission] = await tryAttachCommissionToLessons(userId!, [
      toLessonPaymentView(lesson),
    ]);

    return res.json({ lesson: lessonWithCommission });
  } catch (error) {
    console.error("Get lesson error:", error);
    return res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};
