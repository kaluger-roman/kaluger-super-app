import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { PaymentReceiptError } from "../../utils";
import {
  LESSON_NOT_FOUND,
  PAYMENT_CANDIDATE_PAGE_SIZE,
  STUDENT_NOT_FOUND,
} from "./paymentReceipts.constants";
import { startOfPaymentDay } from "./paymentReceiptsDates";
import type { PaymentCandidateQuery } from "./paymentReceipts.types";

export const eligibleLessonWhere = (
  tutorId: string,
  studentId: string
): Prisma.LessonWhereInput => ({
  tutorId,
  studentId,
  isPaid: false,
  price: { gt: 0 },
  status: { not: "CANCELLED" },
  paymentAllocation: { is: null },
});

export const requireOwnedStudent = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  studentId: string
) => {
  const student = await tx.student.findFirst({
    where: { id: studentId, tutorId },
    select: { id: true },
  });
  if (!student) throw new PaymentReceiptError(404, STUDENT_NOT_FOUND);
};

const compareAfter = (startTime: Date, id: string): Prisma.LessonWhereInput => ({
  OR: [{ startTime: { gt: startTime } }, { startTime, id: { gt: id } }],
});

const compareBefore = (startTime: Date, id: string): Prisma.LessonWhereInput => ({
  OR: [{ startTime: { lt: startTime } }, { startTime, id: { lt: id } }],
});

const monthWhere = (month: string, timezone: string): Prisma.LessonWhereInput => {
  const firstDay = `${month}-01`;
  const next = new Date(`${firstDay}T00:00:00.000Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return {
    startTime: {
      gte: startOfPaymentDay(firstDay, timezone),
      lte: new Date(startOfPaymentDay(next.toISOString().slice(0, 10), timezone).getTime() - 1),
    },
  };
};

const modeWhere = ({
  mode,
  anchorLessonId,
  reference,
  month,
  timezone,
}: PaymentCandidateQuery): Prisma.LessonWhereInput => {
  if (mode === "month" && month) return monthWhere(month, timezone);
  if (mode === "before") {
    return anchorLessonId
      ? compareBefore(reference, anchorLessonId)
      : { startTime: { lt: reference } };
  }
  return anchorLessonId
    ? compareAfter(reference, anchorLessonId)
    : { startTime: { gte: reference } };
};

export const listPaymentCandidates = (tutorId: string, query: PaymentCandidateQuery) =>
  prisma.$transaction(
    async (tx) => {
      await requireOwnedStudent(tx, tutorId, query.studentId);
      if (query.anchorLessonId) {
        const anchor = await tx.lesson.findFirst({
          where: { id: query.anchorLessonId, tutorId },
          select: { id: true },
        });
        if (!anchor) throw new PaymentReceiptError(404, LESSON_NOT_FOUND);
      }

      const order = query.mode === "before" ? "desc" : "asc";
      const where: Prisma.LessonWhereInput = {
        ...eligibleLessonWhere(tutorId, query.studentId),
        ...(query.anchorLessonId && { id: { not: query.anchorLessonId } }),
        ...modeWhere(query),
      };
      const position =
        query.cursor &&
        (order === "desc" ? compareBefore : compareAfter)(query.cursor.startTime, query.cursor.id);
      const [rows, total] = await Promise.all([
        tx.lesson.findMany({
          where: position ? { AND: [where, position] } : where,
          orderBy: [{ startTime: order }, { id: order }],
          take: PAYMENT_CANDIDATE_PAGE_SIZE + 1,
          select: {
            id: true,
            subject: true,
            lessonType: true,
            startTime: true,
            endTime: true,
            status: true,
            price: true,
            updatedAt: true,
          },
        }),
        tx.lesson.count({ where }),
      ]);
      const lessons = rows.slice(0, PAYMENT_CANDIDATE_PAGE_SIZE).map((lesson) => ({
        ...lesson,
        price: Number(lesson.price),
      }));
      const last = lessons.at(-1);
      const nextCursor =
        rows.length > PAYMENT_CANDIDATE_PAGE_SIZE && last
          ? Buffer.from(JSON.stringify([last.startTime.toISOString(), last.id])).toString(
              "base64url"
            )
          : null;
      return { lessons, nextCursor, total };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }
  );
