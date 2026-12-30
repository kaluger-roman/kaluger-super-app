import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import type { CommissionLessonInput } from "../../types";
import { allocateCommission } from "../../utils";
import type {
  CommissionLessonRow,
  CommissionPeriod,
  CommissionStudentRow,
  DeletedCommissionCredit,
  StudentCommissionAllocation,
} from "./commission.types";

const LESSON_SELECT = {
  id: true,
  studentId: true,
  startTime: true,
  price: true,
  receivedAmount: true,
  status: true,
  isPaid: true,
  paymentDate: true,
  paymentAllocations: {
    select: {
      id: true,
      amount: true,
      sourcePaymentDate: true,
      receipt: { select: { receivedAt: true } },
    },
  },
} as const;

const toAmount = (value: { toNumber: () => number } | null) => value?.toNumber() ?? null;

const toAllocatorInput = (lesson: CommissionLessonRow): CommissionLessonInput => ({
  id: lesson.id,
  startTime: lesson.startTime,
  paymentDate: lesson.paymentDate,
  price: toAmount(lesson.price),
  receivedAmount: toAmount(lesson.receivedAmount),
  status: lesson.status,
  isPaid: lesson.isPaid,
  paymentAllocations: lesson.paymentAllocations.map(
    ({ id, amount, sourcePaymentDate, receipt }) => ({
      id,
      amount: amount.toNumber(),
      // Keep the legacy source-date order for a single linked payment. A lesson's
      // projected date cannot be a fallback for several different receipts.
      paymentDate:
        sourcePaymentDate ??
        (lesson.paymentAllocations.length === 1 ? lesson.paymentDate : receipt.receivedAt),
    })
  ),
});

export const groupLessonsByStudent = (lessons: CommissionLessonRow[]) => {
  const byStudentId = new Map<string, CommissionLessonRow[]>();

  for (const lesson of lessons) {
    if (!lesson.studentId) continue;

    const group = byStudentId.get(lesson.studentId);
    if (group) {
      group.push(lesson);
    } else {
      byStudentId.set(lesson.studentId, [lesson]);
    }
  }

  return byStudentId;
};

const loadDeletedCredits = async (
  client: Prisma.TransactionClient,
  tutorId: string,
  studentIds: string[]
) => {
  const allocations = await client.paymentAllocation.findMany({
    where: {
      lessonId: null,
      deletedCommissionCredit: { gt: 0 },
      receipt: { tutorId, studentId: { in: studentIds } },
    },
    select: {
      id: true,
      deletedCommissionCredit: true,
      receipt: { select: { studentId: true, receivedAt: true } },
    },
  });
  const creditsByStudent = new Map<string, DeletedCommissionCredit[]>();

  for (const { id, deletedCommissionCredit, receipt } of allocations) {
    if (!receipt.studentId || !deletedCommissionCredit) continue;
    const credit = {
      allocationId: id,
      amount: deletedCommissionCredit.toNumber(),
      paymentDate: receipt.receivedAt,
    };
    const credits = creditsByStudent.get(receipt.studentId);
    if (credits) credits.push(credit);
    else creditsByStudent.set(receipt.studentId, [credit]);
  }

  return creditsByStudent;
};

// A deleted paid lesson has already repaid part of the commission. Keep that
// credit in the receipt and reserve it before allocating the remaining balance.
export const loadStudentAllocations = async (
  tutorId: string,
  studentIds?: string[],
  client: Prisma.TransactionClient = prisma
): Promise<StudentCommissionAllocation[]> => {
  if (studentIds && studentIds.length === 0) return [];
  const students: CommissionStudentRow[] = await client.student.findMany({
    where: {
      tutorId,
      OR: [
        { commissionAmount: { gt: 0 } },
        {
          paymentReceipts: {
            some: {
              allocations: {
                some: {
                  lessonId: null,
                  deletedCommissionCredit: { gt: 0 },
                },
              },
            },
          },
        },
      ],
      ...(studentIds ? { id: { in: studentIds } } : {}),
    },
    select: { id: true, commissionAmount: true, archived: true },
  });
  if (students.length === 0) return [];

  const ids = students.map((student) => student.id);
  const [lessons, deletedByStudent] = await Promise.all([
    client.lesson.findMany({ where: { tutorId, studentId: { in: ids } }, select: LESSON_SELECT }),
    loadDeletedCredits(client, tutorId, ids),
  ]);
  const lessonsByStudent = groupLessonsByStudent(lessons);

  return students.map((student) => {
    const studentLessons = lessonsByStudent.get(student.id) ?? [];
    const deletedCredits = deletedByStudent.get(student.id) ?? [];
    const total = student.commissionAmount.toNumber();
    const available = Math.max(0, total - sumAmounts(deletedCredits.map(({ amount }) => amount)));
    const allocation = allocateCommission({
      commissionAmount: available,
      lessons: studentLessons.map(toAllocatorInput),
    });

    return {
      student,
      lessons: studentLessons,
      deletedCredits,
      allocation: { ...allocation, repaid: sumAmounts([total, -allocation.remaining]) },
    };
  });
};

export const isWithinPeriod = (date: Date, period: CommissionPeriod) =>
  date >= period.gte && date <= period.lte;

// Sums are added up in whole kopecks so a long list of two-decimal amounts
// cannot drift away from the exact total.
export const sumAmounts = (amounts: number[]) =>
  amounts.reduce((total, amount) => total + Math.round(amount * 100), 0) / 100;
