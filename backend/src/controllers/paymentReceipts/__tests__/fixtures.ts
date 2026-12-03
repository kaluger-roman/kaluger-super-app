import type { Lesson, Prisma } from "@prisma/client";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { uniqueEmail } from "../../../__tests__/helpers";
import { app } from "../../../index";
import { prisma } from "../../../lib/prisma";
import { generateToken } from "../../../utils";

export const createPaymentTutor = async () => {
  const tutor = await prisma.user.create({
    data: {
      email: uniqueEmail(),
      password: "hash",
      name: "Репетитор",
      students: { create: { name: "Ученик" } },
    },
    include: { students: true },
  });
  const [student] = tutor.students;
  const token = generateToken({ userId: tutor.id, email: tutor.email });
  const api = request(app);
  const headers = { Authorization: `Bearer ${token}`, "X-Timezone": "Europe/Moscow" };
  return {
    id: tutor.id,
    studentId: student.id,
    get: (path: string) => api.get(`/api${path}`).set(headers),
    post: (path: string) => api.post(`/api${path}`).set(headers),
    put: (path: string) => api.put(`/api${path}`).set(headers),
    patch: (path: string) => api.patch(`/api${path}`).set(headers),
    delete: (path: string) => api.delete(`/api${path}`).set(headers),
  };
};

export type PaymentTutor = Awaited<ReturnType<typeof createPaymentTutor>>;

export const makeLesson = (
  tutor: PaymentTutor,
  start: string | Date,
  input: Partial<Prisma.LessonUncheckedCreateInput> = {}
) => {
  const startTime = new Date(start);
  return prisma.lesson.create({
    data: {
      tutorId: tutor.id,
      studentId: tutor.studentId,
      startTime,
      endTime: new Date(startTime.getTime() + 60 * 60 * 1000),
      subject: "MATHEMATICS",
      lessonType: "SCHOOL",
      status: "COMPLETED",
      price: 1000,
      ...input,
    },
  });
};

export const makeShare = (lesson: Lesson, amountKopecks: number) => ({
  lessonId: lesson.id,
  expectedUpdatedAt: lesson.updatedAt.toISOString(),
  amountKopecks,
});

export const createCommand = (
  tutor: PaymentTutor,
  allocations: ReturnType<typeof makeShare>[],
  date = "2026-11-30"
) => ({
  requestId: randomUUID(),
  studentId: tutor.studentId,
  date,
  amountKopecks: allocations.reduce((sum, item) => sum + item.amountKopecks, 0),
  allocations,
});

export const canCreateReceipt = async (tutor: PaymentTutor, lessons: Lesson[]) => {
  const shares = lessons.map((lesson) => makeShare(lesson, 100000));
  const result = await tutor
    .post("/payment-receipts")
    .send(createCommand(tutor, shares))
    .expect(200);
  return String(result.body.receiptId);
};
