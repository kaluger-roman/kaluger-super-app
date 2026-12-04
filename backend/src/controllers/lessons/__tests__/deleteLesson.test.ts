import request from "supertest";
import { app } from "../../../index";
import { prisma } from "../../../lib/prisma";
import { processRecurringLessons } from "../../../services/recurringLessons";
import { generateToken } from "../../../utils/auth";
import { faker } from "@faker-js/faker";
import { uniqueEmail } from "../../../__tests__/helpers";

describe("deleteLesson controller", () => {
  let authToken: string;
  let userId: string;
  let studentId: string;

  beforeAll(async () => {
    // create test user
    const user = await prisma.user.create({
      data: {
        email: uniqueEmail(),
        password: "hashed_password",
        name: faker.person.fullName(),
      },
    });

    userId = user.id;
    authToken = generateToken({ userId: user.id, email: user.email });

    const student = await prisma.student.create({
      data: {
        name: faker.person.fullName(),
        contactMethod: "WHATSAPP",
        tutorId: userId,
      },
    });

    studentId = student.id;
  });

  afterAll(async () => {
    // cleanup
    await prisma.lesson.deleteMany({ where: { tutorId: userId } });
    await prisma.student.deleteMany({ where: { tutorId: userId } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it("returns 404 when lesson not found", async () => {
    await request(app)
      .delete(`/api/lessons/non-existent-id`)
      .set("Authorization", `Bearer ${authToken}`)
      .expect(404)
      .then((res) => {
        expect(res.body.error).toBeDefined();
      });
  });

  it("deletes a single lesson when not recurring or deleteAllFuture false", async () => {
    const lesson = await prisma.lesson.create({
      data: {
        tutorId: userId,
        studentId,
        subject: "MATHEMATICS",
        lessonType: "EGE",
        startTime: new Date(),
        endTime: new Date(Date.now() + 3600000),
        isRecurring: false,
        status: "SCHEDULED",
      },
    });

    await request(app)
      .delete(`/api/lessons/${lesson.id}`)
      .set("Authorization", `Bearer ${authToken}`)
      .send({ deleteAllFuture: false })
      .expect(200)
      .then((res) => {
        expect(res.body.message).toBe("Урок успешно удален");
      });

    const found = await prisma.lesson.findUnique({ where: { id: lesson.id } });
    expect(found).toBeNull();
  });

  it("does not delete other recurring lessons when deleteAllFuture is false", async () => {
    // create recurring lesson
    const rLesson = await prisma.lesson.create({
      data: {
        tutorId: userId,
        studentId,
        subject: "MATHEMATICS",
        lessonType: "SCHOOL",
        startTime: new Date(),
        endTime: new Date(Date.now() + 3600000),
        isRecurring: true,
        status: "SCHEDULED",
      },
    });

    const rLesson2 = await prisma.lesson.create({
      data: {
        tutorId: userId,
        studentId,
        subject: "MATHEMATICS",
        lessonType: "SCHOOL",
        startTime: new Date(Date.now() + 7 * 24 * 3600 * 1000),
        endTime: new Date(Date.now() + 7 * 24 * 3600 * 1000 + 3600000),
        isRecurring: true,
        status: "SCHEDULED",
      },
    });

    await request(app)
      .delete(`/api/lessons/${rLesson.id}`)
      .set("Authorization", `Bearer ${authToken}`)
      .send({ deleteAllFuture: false })
      .expect(200)
      .then((res) => {
        expect(res.body.message).toBe("Урок успешно удален");
      });

    const found1 = await prisma.lesson.findUnique({
      where: { id: rLesson.id },
    });
    const found2 = await prisma.lesson.findUnique({
      where: { id: rLesson2.id },
    });

    expect(found1).toBeNull();
    expect(found2).not.toBeNull();
  });

  it("does not delete COMPLETED or CANCELLED lessons when deleting a series", async () => {
    // create series: one scheduled, one completed, one cancelled
    const base = new Date(Date.now() + 3 * 24 * 3600 * 1000);

    const s1 = await prisma.lesson.create({
      data: {
        tutorId: userId,
        studentId,
        subject: "PHYSICS",
        lessonType: "EGE",
        startTime: base,
        endTime: new Date(base.getTime() + 3600000),
        isRecurring: true,
        status: "SCHEDULED",
      },
    });

    const s2 = await prisma.lesson.create({
      data: {
        tutorId: userId,
        studentId,
        subject: "PHYSICS",
        lessonType: "EGE",
        startTime: new Date(base.getTime() + 7 * 24 * 3600 * 1000),
        endTime: new Date(base.getTime() + 7 * 24 * 3600 * 1000 + 3600000),
        isRecurring: true,
        status: "COMPLETED",
      },
    });

    const s3 = await prisma.lesson.create({
      data: {
        tutorId: userId,
        studentId,
        subject: "PHYSICS",
        lessonType: "EGE",
        startTime: new Date(base.getTime() + 14 * 24 * 3600 * 1000),
        endTime: new Date(base.getTime() + 14 * 24 * 3600 * 1000 + 3600000),
        isRecurring: true,
        status: "CANCELLED",
      },
    });

    await request(app)
      .delete(`/api/lessons/${s1.id}`)
      .set("Authorization", `Bearer ${authToken}`)
      .send({ deleteAllFuture: true })
      .expect(200)
      .then((res) => {
        // should delete only s1 (if considered future) or none depending on keys; ensure completed/cancelled are not counted
        expect(typeof res.body.deleted).toBe("number");
      });

    await prisma.lesson.findUnique({ where: { id: s1.id } });
    const f2 = await prisma.lesson.findUnique({ where: { id: s2.id } });
    const f3 = await prisma.lesson.findUnique({ where: { id: s3.id } });

    // Completed and Cancelled should remain
    expect(f2).not.toBeNull();
    expect(f3).not.toBeNull();
  });

  it("deleteAllFuture true when all future recurring lessons are COMPLETED/CANCELLED deletes none and original remains", async () => {
    const base = new Date(Date.now() + 6 * 24 * 3600 * 1000);

    const orig = await prisma.lesson.create({
      data: {
        tutorId: userId,
        studentId,
        subject: "PHYSICS",
        lessonType: "EGE",
        startTime: base,
        endTime: new Date(base.getTime() + 3600000),
        isRecurring: true,
        status: "SCHEDULED",
      },
    });

    // future lessons but with COMPLETED/CANCELLED status (should be excluded)
    const f1 = await prisma.lesson.create({
      data: {
        tutorId: userId,
        studentId,
        subject: "PHYSICS",
        lessonType: "EGE",
        startTime: new Date(base.getTime() + 7 * 24 * 3600 * 1000),
        endTime: new Date(base.getTime() + 7 * 24 * 3600 * 1000 + 3600000),
        isRecurring: true,
        status: "COMPLETED",
      },
    });

    const f2 = await prisma.lesson.create({
      data: {
        tutorId: userId,
        studentId,
        subject: "PHYSICS",
        lessonType: "EGE",
        startTime: new Date(base.getTime() + 14 * 24 * 3600 * 1000),
        endTime: new Date(base.getTime() + 14 * 24 * 3600 * 1000 + 3600000),
        isRecurring: true,
        status: "CANCELLED",
      },
    });

    await request(app)
      .delete(`/api/lessons/${orig.id}`)
      .set("Authorization", `Bearer ${authToken}`)
      .send({ deleteAllFuture: true })
      .expect(200)
      .then((res) => {
        // controller includes the current scheduled lesson in toDeleteIds
        expect(res.body.deleted).toBe(1);
      });

    const foundOrig = await prisma.lesson.findUnique({
      where: { id: orig.id },
    });
    expect(foundOrig).toBeNull();

    // cleanup
    await prisma.lesson.deleteMany({ where: { id: { in: [f1.id, f2.id] } } });
  });

  it.each([
    ["PHYSICS", false],
    ["MATHEMATICS", false],
    ["PHYSICS", true],
  ] as const)(
    "deletes the intended recurring dates with original subject %s and selected move %s",
    async (originalSubject, deleteFromMove) => {
      // create a series of recurring lessons with same key and one with different key
      const baseStart = new Date();
      const seriesStudent = await prisma.student.create({
        data: { tutorId: userId, name: "Проверка удаления серии" },
      });

      // series A - should be deleted
      const lessonA1 = await prisma.lesson.create({
        data: {
          tutorId: userId,
          studentId: seriesStudent.id,
          subject: "PHYSICS",
          lessonType: "EGE",
          startTime: baseStart,
          endTime: new Date(baseStart.getTime() + 3600000),
          isRecurring: true,
          status: "SCHEDULED",
        },
      });

      const lessonA2 = await prisma.lesson.create({
        data: {
          tutorId: userId,
          studentId: seriesStudent.id,
          subject: "PHYSICS",
          lessonType: "EGE",
          startTime: new Date(baseStart.getTime() + 7 * 24 * 3600 * 1000),
          endTime: new Date(baseStart.getTime() + 7 * 24 * 3600 * 1000 + 3600000),
          isRecurring: true,
          status: "SCHEDULED",
        },
      });

      // A one-off move remains outside the original slot when deleting repeats.
      const lessonB = await prisma.lesson.create({
        data: {
          tutorId: userId,
          studentId: seriesStudent.id,
          subject: "MATHEMATICS",
          lessonType: "SCHOOL",
          // make startTime different (1 minute later) so recurring key differs
          startTime: new Date(baseStart.getTime() + 60 * 1000),
          endTime: new Date(baseStart.getTime() + 3600000),
          isRecurring: true,
          recurringOriginalStartTime: baseStart,
          recurringOriginalDetails: {
            subject: originalSubject,
            lessonType: "EGE",
            durationMs: 3600000,
            price: null,
          },
          status: "RESCHEDULED",
          isTaxExempt: true,
        },
      });
      const destination = await prisma.lesson.create({
        data: {
          tutorId: userId,
          studentId: seriesStudent.id,
          subject: lessonB.subject,
          lessonType: lessonB.lessonType,
          startTime: new Date(lessonB.startTime.getTime() + 7 * 24 * 3600000),
          endTime: new Date(lessonB.endTime.getTime() + 7 * 24 * 3600000),
          isRecurring: true,
        },
      });

      await request(app)
        .delete(`/api/lessons/${deleteFromMove ? lessonB.id : lessonA1.id}`)
        .set("Authorization", `Bearer ${authToken}`)
        .send({ deleteAllFuture: true })
        .expect(200)
        .then((res) => {
          expect(res.body.message).toMatch(/Будущие регулярные уроки/);
          expect(typeof res.body.deleted).toBe("number");
        });

      const foundA1 = await prisma.lesson.findUnique({
        where: { id: lessonA1.id },
      });
      const foundA2 = await prisma.lesson.findUnique({
        where: { id: lessonA2.id },
      });
      const foundB = await prisma.lesson.findUnique({
        where: { id: lessonB.id },
      });

      expect(foundA1).toBeNull();
      expect(foundA2).toBeNull();
      if (deleteFromMove) {
        expect(foundB).toBeNull();
      } else {
        expect(foundB).toMatchObject({
          id: lessonB.id,
          isRecurring: false,
          recurringOriginalStartTime: null,
          status: "RESCHEDULED",
          isTaxExempt: true,
        });
      }
      await processRecurringLessons({ tutorIds: [userId] });
      const remaining = await prisma.lesson.findMany({
        where: { tutorId: userId, studentId: seriesStudent.id, isRecurring: true },
        select: { id: true, startTime: true },
      });
      expect(remaining).toContainEqual({ id: destination.id, startTime: destination.startTime });
      expect(
        remaining.every(
          ({ startTime }) => startTime.getUTCMinutes() === destination.startTime.getUTCMinutes()
        )
      ).toBe(true);
    }
  );

  it("rolls back lesson deletion when reminder cancellation fails — single delete (regression: bug-hunt 2026-05-24 #7)", async () => {
    const lesson = await prisma.lesson.create({
      data: {
        tutorId: userId,
        studentId,
        subject: "MATHEMATICS",
        lessonType: "EGE",
        startTime: new Date(Date.now() + 24 * 60 * 60 * 1000),
        endTime: new Date(Date.now() + 25 * 60 * 60 * 1000),
        isRecurring: false,
        status: "SCHEDULED",
      },
    });
    const reminder = await prisma.scheduledReminder.create({
      data: {
        scheduledAt: new Date(Date.now() + 23 * 60 * 60 * 1000),
        intervalMinutes: 60,
        lessonId: lesson.id,
        userId,
        status: "PENDING",
      },
    });

    const originalTransaction = prisma.$transaction;
    prisma.$transaction = jest
      .fn()
      .mockImplementationOnce(async (cb: (tx: typeof prisma) => Promise<unknown>) => {
        const fakeTx = {
          ...prisma,
          scheduledReminder: {
            ...prisma.scheduledReminder,
            updateMany: jest.fn().mockRejectedValueOnce(new Error("DB error")),
          },
        };
        return cb(fakeTx as never);
      });

    await request(app)
      .delete(`/api/lessons/${lesson.id}`)
      .set("Authorization", `Bearer ${authToken}`)
      .send({ deleteAllFuture: false })
      .expect(500);

    prisma.$transaction = originalTransaction;

    const lessonAfter = await prisma.lesson.findUnique({ where: { id: lesson.id } });
    const reminderAfter = await prisma.scheduledReminder.findUnique({
      where: { id: reminder.id },
    });
    expect(lessonAfter).not.toBeNull();
    expect(reminderAfter?.status).toBe("PENDING");
  });

  it("cancels PROCESSING reminders in addition to PENDING when deleting lesson (regression: bug-hunt 2026-05-24 #7)", async () => {
    const lesson = await prisma.lesson.create({
      data: {
        tutorId: userId,
        studentId,
        subject: "PHYSICS",
        lessonType: "EGE",
        startTime: new Date(Date.now() + 24 * 60 * 60 * 1000),
        endTime: new Date(Date.now() + 25 * 60 * 60 * 1000),
        isRecurring: false,
        status: "SCHEDULED",
      },
    });
    const processingReminder = await prisma.scheduledReminder.create({
      data: {
        scheduledAt: new Date(Date.now() + 23 * 60 * 60 * 1000),
        intervalMinutes: 60,
        lessonId: lesson.id,
        userId,
        status: "PROCESSING",
        claimedAt: new Date(),
      },
    });

    let capturedWhere: unknown = null;
    const originalTransaction = prisma.$transaction.bind(prisma);
    const txSpy = jest.spyOn(prisma, "$transaction").mockImplementation(((arg: unknown) => {
      if (typeof arg === "function") {
        return (
          originalTransaction as unknown as (
            cb: (tx: unknown) => Promise<unknown>
          ) => Promise<unknown>
        )(async (tx: unknown) => {
          const txClient = tx as {
            scheduledReminder: {
              updateMany: (args: { where?: unknown; data: unknown }) => Promise<unknown>;
            };
          };
          const originalUpdateMany = txClient.scheduledReminder.updateMany.bind(
            txClient.scheduledReminder
          );
          txClient.scheduledReminder.updateMany = (args) => {
            capturedWhere = args.where;
            return originalUpdateMany(args);
          };
          return (arg as (tx: unknown) => Promise<unknown>)(tx);
        });
      }
      return (originalTransaction as (a: unknown) => Promise<unknown>)(arg);
    }) as unknown as typeof prisma.$transaction);

    await request(app)
      .delete(`/api/lessons/${lesson.id}`)
      .set("Authorization", `Bearer ${authToken}`)
      .send({ deleteAllFuture: false })
      .expect(200);

    txSpy.mockRestore();

    expect(capturedWhere).toMatchObject({
      status: { in: expect.arrayContaining(["PENDING", "PROCESSING"]) },
    });

    const reminderAfter = await prisma.scheduledReminder.findUnique({
      where: { id: processingReminder.id },
    });
    expect(reminderAfter === null || reminderAfter.status === "CANCELLED").toBe(true);
  });
});
