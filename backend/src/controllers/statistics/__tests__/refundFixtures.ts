import type { LessonStatus } from "@prisma/client";
import request from "supertest";
import { uniqueEmail } from "../../../__tests__/helpers";
import { app } from "../../../index";
import { prisma } from "../../../lib/prisma";
import type { LessonStatistics } from "../../../services/statistics";
import type { IncomeHistoryDto, IncomeHistoryReceiptDto } from "../../../types";
import { generateToken } from "../../../utils";

export const NOVEMBER = {
  startDate: "2025-11-01T00:00:00.000Z",
  endDate: "2025-11-30T23:59:59.999Z",
};
export const DECEMBER = {
  startDate: "2025-12-01T00:00:00.000Z",
  endDate: "2025-12-31T23:59:59.999Z",
};
export const BOTH_MONTHS = { ...NOVEMBER, endDate: DECEMBER.endDate };

export const createReportTutor = async () => {
  const {
    id,
    email,
    students: [student],
  } = await prisma.user.create({
    data: {
      email: uniqueEmail(),
      name: "Репетитор",
      password: "hash",
      students: { create: { name: "Анна" } },
    },
    include: { students: true },
  });
  const auth = { Authorization: `Bearer ${generateToken({ userId: id, email })}` };
  const get = (url: string, zone = "UTC") =>
    request(app).get(`/api${url}`).set(auth).set("X-Timezone", zone);
  return {
    id,
    studentId: student.id,
    get,
    post: (url: string) => request(app).post(`/api${url}`).set(auth).set("X-Timezone", "UTC"),
    put: (url: string) => request(app).put(`/api${url}`).set(auth).set("X-Timezone", "UTC"),
    delete: (url: string) => request(app).delete(`/api${url}`).set(auth).set("X-Timezone", "UTC"),
    dispose: () => prisma.user.delete({ where: { id } }),
    history: async (query: Record<string, string>, zone = "UTC"): Promise<IncomeHistoryDto> =>
      (await get("/statistics/income-history", zone).query(query).expect(200)).body,
    statistics: async (query: Record<string, string>, zone = "UTC"): Promise<LessonStatistics> =>
      (await get("/statistics", zone).query(query).expect(200)).body,
    details: async (receiptId: string): Promise<IncomeHistoryReceiptDto> =>
      (await get(`/payment-receipts/${receiptId}`).expect(200)).body,
  };
};

export type ReportTutor = Awaited<ReturnType<typeof createReportTutor>>;

type Share = {
  amount: number;
  start?: string;
  price?: number;
  status?: LessonStatus;
  deleted?: boolean;
  exempt?: boolean;
  sourcePaymentDate?: string;
};

export const createPayment = async (
  tutor: ReportTutor,
  shares: Share[] = [{ amount: 1000 }],
  paid = "2025-11-10T12:00:00Z"
) => {
  const receivedAt = new Date(paid);
  const receipt = await prisma.paymentReceipt.create({
    data: {
      tutorId: tutor.id,
      studentId: tutor.studentId,
      receivedAt,
      amount: shares.reduce((sum, { amount }) => sum + Math.round(amount * 100), 0) / 100,
    },
  });
  const ids: string[] = [];
  for (const share of shares) {
    const startTime = share.start ? new Date(share.start) : receivedAt;
    const snapshot = {
      startTime,
      endTime: new Date(startTime.getTime() + 3600000),
      price: share.price ?? 1000,
      status: share.status ?? "COMPLETED",
      isTaxExempt: share.exempt ?? false,
      subject: "MATHEMATICS" as const,
      lessonType: "SCHOOL" as const,
    };
    const lesson = share.deleted
      ? null
      : await prisma.lesson.create({
          data: {
            ...snapshot,
            tutorId: tutor.id,
            studentId: tutor.studentId,
            isPaid: true,
            paymentDate: receivedAt,
            receivedAmount: share.amount,
          },
        });
    const allocation = await prisma.paymentAllocation.create({
      data: {
        ...snapshot,
        receiptId: receipt.id,
        amount: share.amount,
        lessonId: lesson?.id,
        sourcePaymentDate: share.sourcePaymentDate ? new Date(share.sourcePaymentDate) : null,
      },
    });
    ids.push(allocation.id);
  }

  return {
    id: receipt.id,
    refund: (date: string, shares: number[], voided = false) =>
      prisma.paymentRefund.create({
        data: {
          receiptId: receipt.id,
          refundedAt: new Date(date),
          voidedAt: voided ? new Date() : null,
          amount: shares.reduce((sum, value) => sum + Math.round(value * 100), 0) / 100,
          allocations: {
            create: shares.flatMap((amount, index) =>
              amount ? [{ allocationId: ids[index], amount }] : []
            ),
          },
        },
      }),
  };
};
