import { randomUUID } from "crypto";
import request from "supertest";
import { app } from "../../../index";
import { prisma } from "../../../lib/prisma";
import * as wsManager from "../../../lib/wsManager";
import { processRecurringLessons } from "../../../services/recurringLessons";
import { generateToken } from "../../../utils/auth";

const TAX_EXEMPT_ERROR = "Некорректное значение признака «Не облагается налогом»";
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

const at = (daysFromNow: number, hourUtc = 10) => {
  const date = new Date(Date.now() + daysFromNow * DAY_MS);
  date.setUTCHours(hourUtc, 0, 0, 0);
  return date;
};

describe("lesson isTaxExempt", () => {
  let userId: string;
  let authToken: string;
  let studentId: string;

  const createTutor = async () => {
    const user = await prisma.user.create({
      data: { email: `tax-exempt-${randomUUID()}@test.local`, password: "x", name: "Учитель" },
    });
    return { id: user.id, token: generateToken({ userId: user.id, email: user.email }) };
  };

  const createLessonRow = (data: {
    startTime: Date;
    status?: "SCHEDULED" | "CANCELLED" | "COMPLETED" | "RESCHEDULED";
    isRecurring?: boolean;
    isTaxExempt?: boolean;
    isPaid?: boolean;
    paymentDate?: Date | null;
    price?: number;
    tutorId?: string;
    studentId?: string | null;
    prospectName?: string;
  }) =>
    prisma.lesson.create({
      data: {
        tutorId: data.tutorId ?? userId,
        studentId: data.studentId === undefined ? studentId : data.studentId,
        prospectName: data.prospectName,
        subject: "MATHEMATICS",
        lessonType: "SCHOOL",
        startTime: data.startTime,
        endTime: new Date(data.startTime.getTime() + HOUR_MS),
        status: data.status ?? "SCHEDULED",
        isRecurring: data.isRecurring ?? false,
        isTaxExempt: data.isTaxExempt ?? false,
        isPaid: data.isPaid ?? false,
        paymentDate: data.paymentDate ?? null,
        price: data.price ?? 1000,
      },
    });

  const findLesson = (id: string) => prisma.lesson.findUniqueOrThrow({ where: { id } });
  const setStudentRule = (taxRule: "WITH_TAX" | "WITHOUT_TAX" | null) =>
    prisma.student.update({ where: { id: studentId }, data: { taxRule } });

  const createBody = (overrides: Record<string, unknown> = {}) => ({
    studentId,
    subject: "MATHEMATICS",
    lessonType: "SCHOOL",
    startTime: at(3).toISOString(),
    endTime: new Date(at(3).getTime() + HOUR_MS).toISOString(),
    price: 1000,
    ...overrides,
  });

  const postLesson = (body: Record<string, unknown>) =>
    request(app).post("/api/lessons").set("Authorization", `Bearer ${authToken}`).send(body);

  const putLesson = (id: string, body: Record<string, unknown>) =>
    request(app).put(`/api/lessons/${id}`).set("Authorization", `Bearer ${authToken}`).send(body);

  beforeEach(async () => {
    const tutor = await createTutor();
    userId = tutor.id;
    authToken = tutor.token;
    const student = await prisma.student.create({
      data: { name: "Ученик", contactMethod: "WHATSAPP", tutorId: userId },
    });
    studentId = student.id;
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await prisma.lesson.deleteMany({ where: { tutorId: userId } });
    await prisma.studentUser.deleteMany({ where: { student: { tutorId: userId } } });
    await prisma.student.deleteMany({ where: { tutorId: userId } });
    await prisma.user.delete({ where: { id: userId } });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("POST /api/lessons", () => {
    it("should save isTaxExempt for a single lesson", async () => {
      const res = await postLesson(createBody({ isTaxExempt: true })).expect(201);

      expect(res.body.lesson.isTaxExempt).toBe(true);
      expect((await findLesson(res.body.lesson.id)).isTaxExempt).toBe(true);
    });

    it("should default isTaxExempt to false when the field is omitted", async () => {
      const res = await postLesson(createBody()).expect(201);

      expect(res.body.lesson.isTaxExempt).toBe(false);
      expect((await findLesson(res.body.lesson.id)).isTaxExempt).toBe(false);
    });

    it.each([
      ["WITHOUT_TAX", "withoutTax", "withTax"],
      ["WITH_TAX", "withTax", "withoutTax"],
      [null, "withTax", "withoutTax"],
    ] as const)(
      "should resolve %s and keep explicit choices independent from the student's rule",
      async (rule, inherited, opposite) => {
        await setStudentRule(rule);
        const automatic = await postLesson(createBody()).expect(201);
        const manual = await postLesson(
          createBody({ taxChoice: opposite, startTime: at(4), endTime: at(4, 11) })
        ).expect(201);
        const matching = await postLesson(
          createBody({ taxChoice: inherited, startTime: at(5), endTime: at(5, 11) })
        ).expect(201);

        expect(automatic.body.lesson).toMatchObject({
          tax: { mode: inherited, source: "automatic" },
          inheritedTaxMode: inherited,
          isTaxExempt: inherited === "withoutTax",
        });
        expect(manual.body.lesson).toMatchObject({
          tax: { mode: opposite, source: "manual" },
          inheritedTaxMode: inherited,
        });
        expect(matching.body.lesson.tax).toEqual({ mode: inherited, source: "manual" });
        expect(automatic.body.lesson).not.toHaveProperty("legacySeriesTaxExempt");
        expect(automatic.body.lesson).not.toHaveProperty("taxSource");
      }
    );

    it("should save isTaxExempt for a trial lesson without a student", async () => {
      const res = await postLesson(
        createBody({ studentId: undefined, prospectName: "Пётр", isTaxExempt: true })
      ).expect(201);

      expect(res.body.lesson.studentId).toBeNull();
      expect((await findLesson(res.body.lesson.id)).isTaxExempt).toBe(true);
    });

    it.each([true, false])(
      "should set isTaxExempt = %p on every lesson of a new recurring series",
      async (isTaxExempt) => {
        await postLesson(createBody({ isRecurring: true, isTaxExempt })).expect(201);

        const lessons = await prisma.lesson.findMany({ where: { tutorId: userId } });
        expect(lessons.length).toBeGreaterThan(1);
        expect(lessons.every((lesson) => lesson.isTaxExempt === isTaxExempt)).toBe(true);
      }
    );

    it.each([
      ["WITHOUT_TAX", "withTax", true],
      ["WITH_TAX", "withoutTax", false],
    ] as const)(
      "should apply a new exception to the indicated slot only for a %s student",
      async (rule, taxChoice, inheritedExemption) => {
        await setStudentRule(rule);
        const { body } = await postLesson(createBody({ isRecurring: true, taxChoice })).expect(201);
        const lessons = await prisma.lesson.findMany({
          where: { tutorId: userId },
          orderBy: { startTime: "asc" },
        });

        expect(body).not.toHaveProperty("firstTaxExceptionSkipped");
        expect(lessons.length).toBeGreaterThan(1);
        expect(lessons[0]).toMatchObject({
          id: body.lesson.id,
          isTaxExempt: !inheritedExemption,
          taxSource: "MANUAL",
        });
        expect(
          lessons
            .slice(1)
            .every(
              (lesson) =>
                lesson.isTaxExempt === inheritedExemption && lesson.taxSource === "AUTOMATIC"
            )
        ).toBe(true);
      }
    );

    it("should report a skipped first exception without applying it to the next date", async () => {
      await setStudentRule("WITHOUT_TAX");
      await createLessonRow({ startTime: at(3) });
      const { body } = await postLesson(
        createBody({ isRecurring: true, taxChoice: "withTax" })
      ).expect(201);
      const lessons = await prisma.lesson.findMany({
        where: { tutorId: userId, isRecurring: true },
      });

      expect(body.firstTaxExceptionSkipped).toBe(true);
      expect(body.lesson.startTime).toBe(at(10).toISOString());
      expect(lessons.length).toBeGreaterThan(1);
      expect(
        lessons.every(({ isTaxExempt, taxSource }) => isTaxExempt && taxSource === "AUTOMATIC")
      ).toBe(true);
    });

    it("should reject inheritance without a student and conflicting tax fields", async () => {
      await postLesson(
        createBody({ studentId: undefined, prospectName: "Пётр", taxChoice: "inherited" })
      ).expect(400);
      await postLesson(createBody({ isTaxExempt: false, taxChoice: "withoutTax" })).expect(400);
      expect(await prisma.lesson.count({ where: { tutorId: userId } })).toBe(0);
    });

    it("should return 400 and create nothing when isTaxExempt is not boolean", async () => {
      const res = await postLesson(createBody({ isRecurring: true, isTaxExempt: "true" })).expect(
        400
      );

      expect(res.body.error).toBe(TAX_EXEMPT_ERROR);
      expect(await prisma.lesson.count({ where: { tutorId: userId } })).toBe(0);
    });
  });

  describe("PUT /api/lessons/:id", () => {
    it("should toggle only isTaxExempt and keep price, status and payment", async () => {
      const paymentDate = new Date(Date.now() - DAY_MS);
      const lesson = await createLessonRow({
        startTime: at(2),
        isPaid: true,
        paymentDate,
        price: 1700,
      });

      const res = await putLesson(lesson.id, { isTaxExempt: true }).expect(200);
      expect(res.body.lesson.isTaxExempt).toBe(true);

      const after = await findLesson(lesson.id);
      expect(after).toMatchObject({ isTaxExempt: true, status: "SCHEDULED", isPaid: true });
      expect(after.price?.toNumber()).toBe(1700);
      expect(after.paymentDate?.getTime()).toBe(paymentDate.getTime());

      await putLesson(lesson.id, { isTaxExempt: false }).expect(200);
      expect((await findLesson(lesson.id)).isTaxExempt).toBe(false);
    });

    it("reconciles an ended lesson's status when saving payment and the tax mode", async () => {
      const lesson = await createLessonRow({ startTime: at(-2) });
      const response = await putLesson(lesson.id, {
        isPaid: true,
        receivedAmount: 1000,
        paymentDate: at(-1),
        taxChoice: "withoutTax",
      }).expect(200);
      expect(response.body.lesson).toMatchObject({
        status: "COMPLETED",
        isPaid: true,
        tax: { mode: "withoutTax", source: "manual" },
      });
    });

    it("restores a missing reminder on an ordinary save without changing the date", async () => {
      const lesson = await createLessonRow({ startTime: at(2), isRecurring: true });
      await prisma.reminderSettings.create({ data: { userId, enabled: true, intervals: [15] } });

      await putLesson(lesson.id, { notes: "Первая запись" }).expect(200);
      await putLesson(lesson.id, { notes: "Вторая запись" }).expect(200);

      const reminders = await prisma.scheduledReminder.findMany({ where: { lessonId: lesson.id } });
      expect(reminders).toMatchObject([{ intervalMinutes: 15, status: "PENDING" }]);

      await prisma.scheduledReminder.update({
        where: { id: reminders[0].id },
        data: { status: "PROCESSING", claimedAt: new Date() },
      });
      await putLesson(lesson.id, { taxChoice: "withoutTax" }).expect(200);
      expect(await prisma.scheduledReminder.findMany({ where: { lessonId: lesson.id } })).toEqual([
        expect.objectContaining({ id: reminders[0].id, status: "PROCESSING" }),
      ]);
    });

    it("should return 404 for another tutor's lesson", async () => {
      const other = await createTutor();
      const otherLesson = await createLessonRow({
        startTime: at(2),
        tutorId: other.id,
        studentId: null,
        prospectName: "Чужой",
      });

      try {
        const res = await putLesson(otherLesson.id, { isTaxExempt: true }).expect(404);
        expect(res.body.error).toBe("Урок не найден");
        expect((await findLesson(otherLesson.id)).isTaxExempt).toBe(false);
      } finally {
        await prisma.lesson.deleteMany({ where: { tutorId: other.id } });
        await prisma.user.delete({ where: { id: other.id } });
      }
    });

    it.each([null, "true", 1, {}])(
      "should return 400 when isTaxExempt is %p",
      async (isTaxExempt) => {
        const lesson = await createLessonRow({ startTime: at(2) });

        const res = await putLesson(lesson.id, { isTaxExempt }).expect(400);

        expect(res.body.error).toBe(TAX_EXEMPT_ERROR);
        expect((await findLesson(lesson.id)).isTaxExempt).toBe(false);
      }
    );

    it("should keep a past cancelled lesson cancelled", async () => {
      const lesson = await createLessonRow({ startTime: at(-3), status: "CANCELLED" });

      const res = await putLesson(lesson.id, { isTaxExempt: true }).expect(200);

      expect(res.body.lesson.status).toBe("CANCELLED");
      expect(await findLesson(lesson.id)).toMatchObject({
        isTaxExempt: true,
        status: "CANCELLED",
      });
    });

    it("should change only the edited lesson of a recurring series", async () => {
      await postLesson(createBody({ isRecurring: true, isTaxExempt: true })).expect(201);
      const series = await prisma.lesson.findMany({
        where: { tutorId: userId },
        orderBy: { startTime: "asc" },
      });

      await putLesson(series[1].id, { isTaxExempt: false }).expect(200);

      const after = await prisma.lesson.findMany({ where: { tutorId: userId } });
      for (const lesson of after) {
        expect(lesson.isTaxExempt).toBe(lesson.id !== series[1].id);
      }
    });

    it("should propagate the price but not isTaxExempt across a recurring series", async () => {
      await postLesson(createBody({ isRecurring: true, price: 1000 })).expect(201);
      const series = await prisma.lesson.findMany({
        where: { tutorId: userId },
        orderBy: { startTime: "asc" },
      });

      await putLesson(series[0].id, { price: 1500, isTaxExempt: true }).expect(200);

      const after = await prisma.lesson.findMany({ where: { tutorId: userId } });
      expect(after.every((lesson) => lesson.price?.toNumber() === 1500)).toBe(true);
      for (const lesson of after) {
        expect(lesson.isTaxExempt).toBe(lesson.id === series[0].id);
      }
    });

    it("should carry the frozen mode across a series move and clear it when a lesson leaves", async () => {
      await setStudentRule(null);
      const first = await createLessonRow({ startTime: at(2), isRecurring: true });
      const second = await createLessonRow({ startTime: at(9), isRecurring: true });
      await prisma.lesson.updateMany({
        where: { id: { in: [first.id, second.id] } },
        data: { legacySeriesTaxExempt: true, taxSource: "LEGACY" },
      });

      const moved = await putLesson(first.id, {
        startTime: at(4),
        endTime: at(4, 11),
        taxChoice: "inherited",
      }).expect(200);
      expect(moved.body.lesson.tax).toEqual({ mode: "withoutTax", source: "automatic" });
      expect(await findLesson(second.id)).toMatchObject({
        startTime: at(11),
        legacySeriesTaxExempt: true,
      });

      await processRecurringLessons({ tutorIds: [userId] });
      const extension = await prisma.lesson.findFirst({
        where: { tutorId: userId, studentId, startTime: at(18) },
      });
      expect(extension).toMatchObject({
        legacySeriesTaxExempt: true,
        isTaxExempt: true,
        taxSource: "AUTOMATIC",
      });

      const other = await prisma.student.create({
        data: { name: "Другой ученик", contactMethod: "WHATSAPP", tutorId: userId, taxRule: null },
      });
      await putLesson(second.id, { studentId: other.id, taxChoice: "inherited" }).expect(200);
      expect(await findLesson(second.id)).toMatchObject({
        studentId: other.id,
        legacySeriesTaxExempt: null,
        isTaxExempt: false,
      });
      await putLesson(first.id, { isRecurring: false, taxChoice: "inherited" }).expect(200);
      expect(await findLesson(first.id)).toMatchObject({
        isRecurring: false,
        legacySeriesTaxExempt: null,
        isTaxExempt: false,
      });
    });

    it.each([
      {
        kind: "old series",
        originalMode: true,
        destinationMode: false,
        status: "SCHEDULED",
        moved: "RESCHEDULED",
      },
      {
        kind: "new series",
        originalMode: null,
        destinationMode: true,
        status: "SCHEDULED",
        moved: "RESCHEDULED",
      },
      {
        kind: "already moved",
        originalMode: true,
        destinationMode: false,
        status: "RESCHEDULED",
        moved: undefined,
      },
    ] as const)(
      "keeps a restored one-off move out of another series ($kind)",
      async ({ originalMode, destinationMode, status, moved }) => {
        await setStudentRule(null);
        const original = await createLessonRow({
          startTime: at(2),
          status,
          isRecurring: true,
          isTaxExempt: originalMode ?? false,
        });
        const destination = await createLessonRow({ startTime: at(3), isRecurring: true });
        await prisma.lesson.update({
          where: { id: original.id },
          data: { taxSource: "LEGACY", legacySeriesTaxExempt: originalMode },
        });
        await prisma.lesson.update({
          where: { id: destination.id },
          data: { taxSource: "LEGACY", legacySeriesTaxExempt: destinationMode },
        });

        await putLesson(original.id, {
          startTime: at(10),
          endTime: new Date(at(10, 11).getTime() + 30 * 60 * 1000),
          price: 1600,
          status: moved,
        }).expect(200);
        await putLesson(original.id, { status: "CANCELLED" }).expect(200);
        await putLesson(original.id, { status: "SCHEDULED" }).expect(200);
        await processRecurringLessons({ tutorIds: [userId] });

        expect(await findLesson(original.id)).toMatchObject({
          isTaxExempt: originalMode ?? false,
          taxSource: "LEGACY",
          isRecurring: true,
          legacySeriesTaxExempt: originalMode,
          recurringOriginalStartTime: original.startTime,
        });
        const continued = await prisma.lesson.findFirstOrThrow({
          where: { tutorId: userId, startTime: at(9) },
        });
        expect(continued).toMatchObject({
          endTime: at(9, 11),
          isTaxExempt: originalMode ?? false,
          taxSource: "AUTOMATIC",
          legacySeriesTaxExempt: originalMode,
        });
        expect(continued.price?.toNumber()).toBe(1000);
        await putLesson(continued.id, { price: 1800 }).expect(200);
        expect((await findLesson(original.id)).price?.toNumber()).toBe(1600);
        expect(
          await prisma.lesson.findFirst({ where: { tutorId: userId, startTime: at(17) } })
        ).toMatchObject({
          isTaxExempt: destinationMode,
          taxSource: "AUTOMATIC",
          legacySeriesTaxExempt: destinationMode,
        });

        await putLesson(original.id, {
          startTime: at(2),
          endTime: at(2, 11),
          status: "RESCHEDULED",
        }).expect(200);
        await putLesson(original.id, { status: "SCHEDULED" }).expect(200);
        expect((await findLesson(original.id)).recurringOriginalStartTime).toEqual(
          original.startTime
        );
        await putLesson(original.id, { status: "SCHEDULED", price: 1800 }).expect(200);
        expect(await findLesson(original.id)).toMatchObject({
          isRecurring: true,
          recurringOriginalStartTime: null,
        });
      }
    );

    it("keeps the original template if only one occurrence's end time changes", async () => {
      await setStudentRule("WITHOUT_TAX");
      const lesson = await createLessonRow({ startTime: at(2), isRecurring: true });

      await putLesson(lesson.id, { endTime: at(2, 12), status: "RESCHEDULED" }).expect(200);
      expect((await findLesson(lesson.id)).recurringOriginalStartTime).toEqual(lesson.startTime);

      await processRecurringLessons({ tutorIds: [userId] });
      expect(
        await prisma.lesson.findFirst({ where: { tutorId: userId, startTime: at(9) } })
      ).toMatchObject({ endTime: at(9, 11), isTaxExempt: true, taxSource: "AUTOMATIC" });
    });

    it("restores the original slot of a recurring lesson explicitly saved without a price", async () => {
      const lesson = await createLessonRow({ startTime: at(2), isRecurring: true });
      await prisma.lesson.update({ where: { id: lesson.id }, data: { price: null } });

      await putLesson(lesson.id, {
        startTime: at(3),
        endTime: at(3, 11),
        status: "RESCHEDULED",
      }).expect(200);
      await putLesson(lesson.id, {
        startTime: at(2),
        endTime: at(2, 11),
        status: "SCHEDULED",
        price: null,
      }).expect(200);

      expect(await findLesson(lesson.id)).toMatchObject({
        isRecurring: true,
        recurringOriginalStartTime: null,
        price: null,
      });
    });

    it("does not start a recurring pattern when an older move with no known origin is restored", async () => {
      const old = await createLessonRow({
        startTime: at(2),
        status: "RESCHEDULED",
        isRecurring: true,
        isTaxExempt: true,
      });
      await prisma.lesson.update({
        where: { id: old.id },
        data: { recurringOriginalUnknown: true },
      });
      await putLesson(old.id, {
        startTime: at(3),
        endTime: at(3, 11),
        status: "RESCHEDULED",
      }).expect(200);
      await putLesson(old.id, { status: "CANCELLED" }).expect(200);
      await putLesson(old.id, { status: "SCHEDULED" }).expect(200);

      await processRecurringLessons({ tutorIds: [userId] });
      expect(await prisma.lesson.count({ where: { tutorId: userId } })).toBe(1);
      expect(await findLesson(old.id)).toMatchObject({
        status: "SCHEDULED",
        recurringOriginalUnknown: true,
        recurringOriginalStartTime: null,
        isTaxExempt: true,
      });
    });

    it("keeps the existing series tax snapshot when a more recent occurrence changes students", async () => {
      await setStudentRule(null);
      const old = await createLessonRow({ startTime: at(2), isRecurring: true });
      await prisma.lesson.update({
        where: { id: old.id },
        data: { isTaxExempt: true, legacySeriesTaxExempt: true, taxSource: "LEGACY" },
      });
      const originalStudent = await prisma.student.create({
        data: { name: "Другой ученик", tutorId: userId },
      });
      const incoming = await createLessonRow({
        startTime: at(9),
        isRecurring: true,
        studentId: originalStudent.id,
      });
      await putLesson(incoming.id, { studentId }).expect(200);
      await processRecurringLessons({ tutorIds: [userId] });

      expect(
        await prisma.lesson.findFirst({ where: { studentId, startTime: at(16) } })
      ).toMatchObject({
        isTaxExempt: true,
        taxSource: "AUTOMATIC",
        legacySeriesTaxExempt: true,
      });
    });

    it("should keep isTaxExempt when a student is linked to a trial lesson", async () => {
      const lesson = await createLessonRow({
        startTime: at(2),
        studentId: null,
        prospectName: "Пробный",
        isTaxExempt: true,
      });

      await putLesson(lesson.id, { studentId }).expect(200);

      expect(await findLesson(lesson.id)).toMatchObject({ studentId, isTaxExempt: true });
    });

    it("should preserve the trial's automatic mode on linking until inheritance is chosen", async () => {
      await setStudentRule("WITHOUT_TAX");
      const created = await postLesson(
        createBody({ studentId: undefined, prospectName: "Пётр" })
      ).expect(201);
      const { id } = created.body.lesson;
      const linked = await putLesson(id, { studentId }).expect(200);
      expect(linked.body.lesson).toMatchObject({
        tax: { mode: "withTax", source: "automatic" },
        inheritedTaxMode: "withoutTax",
      });

      const changed = await putLesson(id, { taxChoice: "inherited" }).expect(200);
      expect(changed.body.lesson.tax).toEqual({ mode: "withoutTax", source: "automatic" });
    });

    it("should keep a legacy source when a normal edit echoes the saved flag", async () => {
      await setStudentRule("WITHOUT_TAX");
      const lesson = await createLessonRow({ startTime: at(2) });
      await prisma.lesson.update({ where: { id: lesson.id }, data: { taxSource: "LEGACY" } });

      const { body } = await putLesson(lesson.id, {
        notes: "Конспект",
        isTaxExempt: false,
      }).expect(200);
      expect(body.lesson).toMatchObject({
        tax: { mode: "withTax", source: "legacy" },
        inheritedTaxMode: "withoutTax",
        notes: "Конспект",
      });
      const edited = await putLesson(lesson.id, { taxChoice: "withTax" }).expect(200);
      expect(edited.body.lesson.tax).toEqual({ mode: "withTax", source: "manual" });
    });

    it("should save tax, homework and a grouped payment together and keep that payment on later edits", async () => {
      const anchor = await createLessonRow({ startTime: at(2) });
      const other = await createLessonRow({ startTime: at(3) });
      const requestId = randomUUID();
      const date = at(0).toISOString().slice(0, 10);
      const saved = await putLesson(anchor.id, {
        taxChoice: "withoutTax",
        isHomeworkSentByTeacher: true,
        paymentReceipt: {
          requestId,
          studentId,
          date,
          amountKopecks: 200000,
          allocations: [anchor, other].map(({ id, updatedAt }) => ({
            lessonId: id,
            expectedUpdatedAt: updatedAt.toISOString(),
            amountKopecks: 100000,
          })),
        },
      }).expect(200);
      expect(saved.body.lesson).toMatchObject({
        tax: { mode: "withoutTax", source: "manual" },
        isHomeworkSentByTeacher: true,
        isPaid: true,
        paymentReceiptId: saved.body.paymentReceipt.receiptId,
      });
      const changed = await putLesson(anchor.id, { taxChoice: "withTax" }).expect(200);
      expect(changed.body.lesson).toMatchObject({
        tax: { mode: "withTax", source: "manual" },
        isHomeworkSentByTeacher: true,
        isPaid: true,
        paymentDate: saved.body.lesson.paymentDate,
        receivedAmount: saved.body.lesson.receivedAmount,
        paymentReceiptId: saved.body.lesson.paymentReceiptId,
      });
      expect(await findLesson(other.id)).toMatchObject({ isPaid: true, isTaxExempt: false });
    });

    it("should transfer the payment of a cancelled lesson without moving the flags", async () => {
      const paymentDate = new Date(Date.now() - DAY_MS);
      const paid = await createLessonRow({
        startTime: at(5),
        isPaid: true,
        paymentDate,
        isTaxExempt: true,
      });
      const next = await createLessonRow({ startTime: at(6) });

      await putLesson(paid.id, { status: "CANCELLED" }).expect(200);

      expect(await findLesson(paid.id)).toMatchObject({
        status: "CANCELLED",
        isPaid: false,
        isTaxExempt: true,
      });
      const nextAfter = await findLesson(next.id);
      expect(nextAfter).toMatchObject({ isPaid: true, isTaxExempt: false });
      expect(nextAfter.paymentDate?.getTime()).toBe(paymentDate.getTime());
    });

    it("should not send isTaxExempt to the student over WebSocket", async () => {
      await prisma.studentUser.create({
        data: {
          email: `tax-exempt-student-${randomUUID()}@test.local`,
          password: "x",
          name: "Ученик",
          isEmailVerified: true,
          studentId,
        },
      });
      const lesson = await createLessonRow({ startTime: at(2) });
      const broadcastEvent = jest.fn();
      jest.spyOn(wsManager, "getWebSocketManager").mockReturnValue({
        broadcastStudentLessonEvent: broadcastEvent,
        broadcastLessonStatusUpdate: jest.fn(),
      } as unknown as ReturnType<typeof wsManager.getWebSocketManager>);

      await putLesson(lesson.id, { isTaxExempt: true }).expect(200);

      const deadline = Date.now() + 2000;
      while (Date.now() < deadline && broadcastEvent.mock.calls.length === 0) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }

      expect(broadcastEvent).toHaveBeenCalledTimes(1);
      const event = broadcastEvent.mock.calls[0][1];
      expect(event.type).toBe("lesson_updated");
      expect(event.lesson.id).toBe(lesson.id);
      expect(event.lesson).not.toHaveProperty("isTaxExempt");
      expect(event.lesson).not.toHaveProperty("tax");
      expect(event.lesson).not.toHaveProperty("inheritedTaxMode");
    });
  });
});
