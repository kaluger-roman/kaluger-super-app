import { randomUUID } from "crypto";
import request from "supertest";
import { app } from "../../../index";
import { prisma } from "../../../lib/prisma";
import type { IncomeHistoryDto, LessonTaxMode, TaxRulePreview } from "../../../types";
import { generateToken } from "../../../utils/auth";

const HOUR_MS = 60 * 60 * 1000;
const SEPTEMBER = {
  startDate: "2026-09-01T00:00:00.000Z",
  endDate: "2026-09-30T23:59:59.999Z",
};
const AUGUST = {
  startDate: "2026-08-01T00:00:00.000Z",
  endDate: "2026-08-31T23:59:59.999Z",
};

type Query = Record<string, string>;

describe("GET /api/statistics/income-history", () => {
  let userId: string;
  let authToken: string;
  let annaId: string;
  let borisId: string;

  const createTutor = async () => {
    const user = await prisma.user.create({
      data: { email: `income-${randomUUID()}@test.local`, password: "x", name: "Учитель" },
    });
    return { id: user.id, token: generateToken({ userId: user.id, email: user.email }) };
  };

  const createStudent = (tutorId: string, name: string) =>
    prisma.student.create({ data: { name, contactMethod: "WHATSAPP", tutorId } });

  const createPaidLesson = (data: {
    startTime: string;
    paymentDate?: string | null;
    price?: number | null;
    receivedAmount?: number;
    studentId?: string | null;
    prospectName?: string;
    status?: "SCHEDULED" | "COMPLETED" | "CANCELLED";
    tutorId?: string;
    isPaid?: boolean;
    isTaxExempt?: boolean;
  }) => {
    const startTime = new Date(data.startTime);
    const price = data.price === undefined ? 1500 : data.price;
    const isPaid = data.isPaid ?? true;
    return prisma.lesson.create({
      data: {
        tutorId: data.tutorId ?? userId,
        studentId: data.studentId === undefined ? annaId : data.studentId,
        prospectName: data.prospectName,
        subject: "MATHEMATICS",
        lessonType: "SCHOOL",
        startTime,
        endTime: new Date(startTime.getTime() + HOUR_MS),
        status: data.status ?? "COMPLETED",
        price,
        isPaid,
        paymentDate:
          data.paymentDate === undefined
            ? startTime
            : data.paymentDate && new Date(data.paymentDate),
        receivedAmount: isPaid ? (data.receivedAmount ?? price ?? 0) : null,
        isTaxExempt: data.isTaxExempt ?? false,
      },
    });
  };

  const setTaxPeriods = async (periods: Array<{ startDate: string; rate: number }>) => {
    await prisma.user.update({ where: { id: userId }, data: { taxEnabled: true } });
    await prisma.taxRatePeriod.createMany({
      data: periods.map((period) => ({
        userId,
        startDate: new Date(period.startDate),
        rate: period.rate,
      })),
    });
  };

  const setCommission = (studentId: string, commissionAmount: number) =>
    prisma.student.update({ where: { id: studentId }, data: { commissionAmount } });

  type HistoryEntry = {
    lessonId: string;
    receivedAmount: number;
    tax: { kind: string; amount?: number; rate?: number } | null;
    commissionCredit: number | null;
  };
  type HistoryDay = {
    date: string;
    total: number;
    taxTotal: number | null;
    entries: HistoryEntry[];
  };

  const getAllDays = async (query: Query) => {
    const days: HistoryDay[] = [];
    let before: string | null = null;
    do {
      const res: request.Response = await getHistory(before ? { ...query, before } : query).expect(
        200
      );
      days.push(...res.body.days);
      before = res.body.page.nextCursor;
    } while (before);
    return days;
  };

  const entriesOf = (days: HistoryDay[]) => days.flatMap((day) => day.entries);

  const entryOf = (days: HistoryDay[], lessonId: string) =>
    entriesOf(days).find((entry) => entry.lessonId === lessonId);

  const sumTaxes = (entries: HistoryEntry[]) =>
    entries.reduce(
      (sum, entry) => sum + (entry.tax?.kind === "TAXED" ? (entry.tax.amount ?? 0) : 0),
      0
    );

  const getHistory = (query: Query, timezone?: string) => {
    const req = request(app)
      .get("/api/statistics/income-history")
      .set("Authorization", `Bearer ${authToken}`)
      .query(query);
    return timezone ? req.set("X-Timezone", timezone) : req;
  };

  const getStatistics = async (query: Query, timezone = "UTC") => {
    const res = await request(app)
      .get("/api/statistics")
      .set("Authorization", `Bearer ${authToken}`)
      .set("X-Timezone", timezone)
      .query(query)
      .expect(200);
    return res.body;
  };

  beforeEach(async () => {
    const tutor = await createTutor();
    userId = tutor.id;
    authToken = tutor.token;
    annaId = (await createStudent(userId, "Анна")).id;
    borisId = (await createStudent(userId, "Борис")).id;
  });

  afterEach(async () => {
    await prisma.lesson.deleteMany({ where: { tutorId: userId } });
    await prisma.student.deleteMany({ where: { tutorId: userId } });
    await prisma.user.delete({ where: { id: userId } });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("should list payments by day from newest to oldest with day totals and a period total", async () => {
    await createPaidLesson({ startTime: "2026-09-03T10:00:00Z", studentId: annaId });
    await createPaidLesson({ startTime: "2026-09-05T12:00:00Z", studentId: borisId, price: 2000 });
    await createPaidLesson({ startTime: "2026-09-03T08:00:00Z", studentId: annaId });

    const res = await getHistory(SEPTEMBER).expect(200);

    expect(res.body.summary).toEqual({
      total: 5000,
      count: 3,
      refundTotal: 0,
      refundCount: 0,
      netTotal: 5000,
      taxTotal: null,
      taxExemptTotal: null,
      commissionTotal: null,
    });
    expect(res.body.days.map((day: { date: string }) => day.date)).toEqual([
      "2026-09-05",
      "2026-09-03",
    ]);
    expect(res.body.days[0].total).toBe(2000);
    expect(res.body.days[1].total).toBe(3000);
    expect(
      res.body.days[1].entries.map((entry: { lessonStartTime: string }) => entry.lessonStartTime)
    ).toEqual(["2026-09-03T08:00:00.000Z", "2026-09-03T10:00:00.000Z"]);
    expect(res.body.days[0].entries[0]).toMatchObject({
      student: { name: "Борис", archived: false },
      prospectName: null,
      subject: "MATHEMATICS",
      lessonType: "SCHOOL",
      lessonStatus: "COMPLETED",
      price: 2000,
      receivedAmount: 2000,
      hasPaymentDate: true,
      tax: null,
      commissionCredit: null,
    });
    expect(res.body.page).toEqual({ nextCursor: null, remainingCount: 0 });
  });

  it("should match the payments card of GET /api/statistics for the same period", async () => {
    await createPaidLesson({ startTime: "2026-09-03T10:00:00Z" });
    await createPaidLesson({ startTime: "2026-09-04T10:00:00Z", paymentDate: null, price: 999.5 });
    await createPaidLesson({
      startTime: "2026-08-20T10:00:00Z",
      paymentDate: "2026-09-02T00:00:00Z",
    });
    await createPaidLesson({ startTime: "2026-09-10T10:00:00Z", isPaid: false });

    const history = (await getHistory(SEPTEMBER).expect(200)).body;
    const statistics = await getStatistics(SEPTEMBER);

    expect(history.summary.total).toBe(statistics.paymentsInRangeSum);
    expect(history.summary.count).toBe(statistics.paymentsInRangeCount);
    expect(history.summary.count).toBe(3);
  });

  it("should show payments of another period when the period changes", async () => {
    await createPaidLesson({ startTime: "2026-09-03T10:00:00Z" });
    await createPaidLesson({ startTime: "2026-08-14T10:00:00Z", price: 1700 });

    const res = await getHistory(AUGUST).expect(200);

    expect(res.body.days.map((day: { date: string }) => day.date)).toEqual(["2026-08-14"]);
    expect(res.body.summary.total).toBe(1700);
  });

  it("should put a payment without a payment date on the lesson day", async () => {
    await createPaidLesson({ startTime: "2026-09-07T10:00:00Z", paymentDate: null });

    const res = await getHistory(SEPTEMBER).expect(200);

    expect(res.body.days[0].date).toBe("2026-09-07");
    expect(res.body.days[0].entries[0].hasPaymentDate).toBe(false);
  });

  it("should keep a cancelled paid lesson without a payment date", async () => {
    await createPaidLesson({
      startTime: "2026-09-07T10:00:00Z",
      paymentDate: null,
      status: "CANCELLED",
    });

    const res = await getHistory(SEPTEMBER).expect(200);

    expect(res.body.days[0].entries[0].lessonStatus).toBe("CANCELLED");
  });

  it("should show a prepayment for a future lesson on the payment day", async () => {
    await createPaidLesson({
      startTime: "2026-10-20T10:00:00Z",
      paymentDate: "2026-09-15T00:00:00Z",
      status: "SCHEDULED",
    });

    const res = await getHistory(SEPTEMBER).expect(200);

    expect(res.body.days[0].date).toBe("2026-09-15");
    expect(res.body.days[0].entries[0]).toMatchObject({
      lessonStatus: "SCHEDULED",
      lessonStartTime: "2026-10-20T10:00:00.000Z",
    });
  });

  it("should show the contact name of a trial lesson without a student", async () => {
    await createPaidLesson({
      startTime: "2026-09-07T10:00:00Z",
      studentId: null,
      prospectName: "Пётр",
      price: 500,
    });

    const res = await getHistory(SEPTEMBER).expect(200);

    expect(res.body.days[0].entries[0]).toMatchObject({ student: null, prospectName: "Пётр" });
  });

  it("should show the current name and the archive flag of an archived student", async () => {
    await createPaidLesson({ startTime: "2026-09-07T10:00:00Z", studentId: annaId });
    await prisma.student.update({
      where: { id: annaId },
      data: { name: "Анна Смирнова", archived: true },
    });

    const res = await getHistory(SEPTEMBER).expect(200);

    expect(res.body.days[0].entries[0].student).toEqual({
      name: "Анна Смирнова",
      archived: true,
    });
  });

  it("should leave out a paid lesson with a zero received amount", async () => {
    await createPaidLesson({ startTime: "2026-09-07T10:00:00Z", receivedAmount: 0 });

    const res = await getHistory(SEPTEMBER).expect(200);

    expect(res.body.days).toEqual([]);
    expect(res.body.summary.count).toBe(0);
  });

  it("should use the X-Timezone day boundary and UTC without the header", async () => {
    await createPaidLesson({
      startTime: "2026-09-04T10:00:00Z",
      paymentDate: "2026-09-04T21:30:00Z",
    });

    const moscow = await getHistory(SEPTEMBER, "Europe/Moscow").expect(200);
    const utc = await getHistory(SEPTEMBER).expect(200);
    const invalid = await getHistory(SEPTEMBER, "Mars/Phobos").expect(200);

    expect(moscow.body.days[0].date).toBe("2026-09-05");
    expect(utc.body.days[0].date).toBe("2026-09-04");
    expect(invalid.body.days[0].date).toBe("2026-09-04");
  });

  it("should return an empty history for a period without payments", async () => {
    const res = await getHistory(SEPTEMBER).expect(200);

    expect(res.body).toEqual({
      summary: {
        total: 0,
        count: 0,
        refundTotal: 0,
        refundCount: 0,
        netTotal: 0,
        taxTotal: null,
        taxExemptTotal: null,
        commissionTotal: null,
      },
      days: [],
      page: { nextCursor: null, remainingCount: 0 },
    });
  });

  it("should page through 120 payments by whole days without repeats or gaps", async () => {
    await prisma.lesson.createMany({
      data: Array.from({ length: 120 }, (_, index) => {
        const day = 1 + Math.floor(index / 4);
        const startTime = new Date(Date.UTC(2026, 8, day, 8 + (index % 4), 0, 0));
        return {
          tutorId: userId,
          studentId: index % 2 === 0 ? annaId : borisId,
          subject: "MATHEMATICS" as const,
          lessonType: "SCHOOL" as const,
          startTime,
          endTime: new Date(startTime.getTime() + HOUR_MS),
          status: "COMPLETED" as const,
          price: 1000,
          isPaid: true,
          paymentDate: startTime,
          receivedAmount: 1000,
        };
      }),
    });

    const seen: string[] = [];
    const pageSizes: number[] = [];
    let before: string | null = null;
    let requests = 0;
    do {
      const query: Query = before ? { ...SEPTEMBER, before } : SEPTEMBER;
      const res = await getHistory(query).expect(200);
      requests += 1;
      const days = res.body.days as Array<{ date: string; entries: Array<{ lessonId: string }> }>;
      const size = days.reduce((count, day) => count + day.entries.length, 0);

      expect(size).toBeLessThanOrEqual(50);
      expect(days.every((day) => day.entries.length === 4)).toBe(true);
      expect(res.body.summary).toMatchObject({ total: 120000, count: 120 });
      expect(res.body.page.remainingCount).toBe(120 - seen.length - size);

      pageSizes.push(size);
      seen.push(...days.flatMap((day) => day.entries.map((entry) => entry.lessonId)));
      before = res.body.page.nextCursor;
    } while (before && requests < 10);

    expect(pageSizes).toEqual([48, 48, 24]);
    expect(seen).toHaveLength(120);
    expect(new Set(seen).size).toBe(120);
  });

  it("should reload every day down to the through day", async () => {
    for (const day of [1, 2, 3, 4]) {
      await createPaidLesson({ startTime: `2026-09-0${day}T10:00:00Z` });
    }

    const res = await getHistory({ ...SEPTEMBER, through: "2026-09-02" }).expect(200);

    expect(res.body.days.map((day: { date: string }) => day.date)).toEqual([
      "2026-09-04",
      "2026-09-03",
      "2026-09-02",
    ]);
    expect(res.body.page).toEqual({ nextCursor: "2026-09-02", remainingCount: 1 });
    expect(res.body.summary.count).toBe(4);
  });

  it.each([
    [{ before: "2026-09-02", through: "2026-09-02" }, "Некорректная позиция продолжения истории"],
    [{ before: "abc" }, "Некорректная позиция продолжения истории"],
    [{ through: "2026-9-2" }, "Некорректная позиция продолжения истории"],
    [{ startDate: "garbage" }, "Некорректный период"],
    [{ endDate: "garbage" }, "Некорректный период"],
  ])("should reject the query %o with 400", async (query, error) => {
    const res = await getHistory({ ...SEPTEMBER, ...query }).expect(400);

    expect(res.body).toEqual({ error });
  });

  describe("tax and commission", () => {
    it("should show tax and commission per payment that match the cards", async () => {
      await setTaxPeriods([{ startDate: "2026-01-01T00:00:00Z", rate: 6 }]);
      await setCommission(borisId, 3000);
      const plain = await createPaidLesson({ startTime: "2026-09-03T10:00:00Z", price: 1000 });
      const exempt = await createPaidLesson({
        startTime: "2026-09-04T10:00:00Z",
        price: 2000,
        isTaxExempt: true,
      });
      const credited = await createPaidLesson({
        startTime: "2026-09-05T10:00:00Z",
        studentId: borisId,
        price: 1500,
      });

      const history = (await getHistory(SEPTEMBER).expect(200)).body;
      const statistics = await getStatistics(SEPTEMBER);

      expect(entryOf(history.days, plain.id)).toMatchObject({
        receivedAmount: 1000,
        tax: { kind: "TAXED", amount: 60, rate: 6 },
        commissionCredit: null,
      });
      expect(entryOf(history.days, exempt.id)).toMatchObject({
        receivedAmount: 2000,
        tax: { kind: "EXEMPT" },
        commissionCredit: null,
      });
      expect(entryOf(history.days, credited.id)).toMatchObject({
        receivedAmount: 1500,
        tax: { kind: "TAXED", amount: 90, rate: 6 },
        commissionCredit: 1500,
      });
      expect(history.summary).toEqual({
        total: 4500,
        count: 3,
        refundTotal: 0,
        refundCount: 0,
        netTotal: 4500,
        taxTotal: 150,
        taxExemptTotal: 2000,
        commissionTotal: 1500,
      });
      expect(history.summary.taxTotal).toBe(statistics.taxAmount);
      expect(history.summary.taxExemptTotal).toBe(statistics.taxExemptIncome);
      expect(history.summary.commissionTotal).toBe(statistics.commissionWrittenOffSum);

      await request(app)
        .put(`/api/lessons/${plain.id}`)
        .set("Authorization", `Bearer ${authToken}`)
        .send({ price: 1200 })
        .expect(200);

      const afterPriceChange = (await getHistory(SEPTEMBER).expect(200)).body;
      expect(entryOf(afterPriceChange.days, plain.id)).toMatchObject({
        receivedAmount: 1000,
        tax: { kind: "TAXED", amount: 60, rate: 6 },
      });
      expect(afterPriceChange.summary.taxTotal).toBe(150);
    });

    it("should reconcile with the cards on rate changes, zero rates, underpayments and price edits", async () => {
      await setTaxPeriods([
        { startDate: "2026-09-10T00:00:00Z", rate: 6 },
        { startDate: "2026-09-20T00:00:00Z", rate: 4 },
        { startDate: "2026-09-28T00:00:00Z", rate: 0 },
      ]);
      await setCommission(borisId, 3000);
      const beforePeriods = await createPaidLesson({ startTime: "2026-09-05T10:00:00Z" });
      const firstRate = await createPaidLesson({
        startTime: "2026-09-12T10:00:00Z",
        studentId: borisId,
        price: 1000,
      });
      const underpaid = await createPaidLesson({
        startTime: "2026-09-13T10:00:00Z",
        price: 2000,
        receivedAmount: 1833.33,
      });
      const repriced = await createPaidLesson({
        startTime: "2026-09-14T10:00:00Z",
        price: 1700,
        receivedAmount: 1500,
      });
      const secondRate = await createPaidLesson({
        startTime: "2026-09-25T10:00:00Z",
        studentId: borisId,
        price: 2500,
      });
      await createPaidLesson({
        startTime: "2026-09-26T10:00:00Z",
        price: 777.77,
        isTaxExempt: true,
      });
      const zeroRate = await createPaidLesson({ startTime: "2026-09-29T10:00:00Z", price: 1100 });
      await createPaidLesson({
        startTime: "2026-09-25T12:00:00Z",
        studentId: borisId,
        price: 900,
        paymentDate: "2026-08-25T00:00:00Z",
      });

      const days = await getAllDays(SEPTEMBER);
      const history = (await getHistory(SEPTEMBER).expect(200)).body;
      const statistics = await getStatistics(SEPTEMBER);

      expect(entryOf(days, beforePeriods.id)?.tax).toEqual({ kind: "OUTSIDE_PERIODS" });
      expect(entryOf(days, firstRate.id)?.tax).toEqual({ kind: "TAXED", amount: 60, rate: 6 });
      expect(entryOf(days, underpaid.id)?.tax).toEqual({ kind: "TAXED", amount: 110, rate: 6 });
      expect(entryOf(days, repriced.id)?.tax).toEqual({ kind: "TAXED", amount: 90, rate: 6 });
      expect(entryOf(days, secondRate.id)?.tax).toEqual({ kind: "TAXED", amount: 100, rate: 4 });
      expect(entryOf(days, zeroRate.id)?.tax).toEqual({ kind: "TAXED", amount: 0, rate: 0 });

      expect(history.summary.total).toBe(statistics.paymentsInRangeSum);
      expect(history.summary.taxTotal).toBe(statistics.taxAmount);
      expect(sumTaxes(entriesOf(days))).toBe(statistics.taxAmount);
      expect(history.summary.taxExemptTotal).toBe(statistics.taxExemptIncome);
      expect(history.summary.commissionTotal).toBe(statistics.commissionWrittenOffSum);
      for (const day of days) {
        expect(day.taxTotal).toBe(sumTaxes(day.entries));
      }
    });

    it("should leave out every tax field when tax accounting is off", async () => {
      await prisma.taxRatePeriod.create({
        data: { userId, startDate: new Date("2026-01-01T00:00:00Z"), rate: 6 },
      });
      await createPaidLesson({ startTime: "2026-09-03T10:00:00Z" });
      await createPaidLesson({ startTime: "2026-09-04T10:00:00Z", isTaxExempt: true });

      const history = (await getHistory(SEPTEMBER).expect(200)).body;

      expect(history.summary.taxTotal).toBeNull();
      expect(history.summary.taxExemptTotal).toBeNull();
      for (const day of history.days) {
        expect(day.taxTotal).toBeNull();
        for (const entry of day.entries) {
          expect(entry.tax).toBeNull();
        }
      }
    });

    it("should leave out every commission field when no student has a commission", async () => {
      await createPaidLesson({ startTime: "2026-09-03T10:00:00Z", studentId: borisId });

      const history = (await getHistory(SEPTEMBER).expect(200)).body;

      expect(history.summary.commissionTotal).toBeNull();
      expect(entriesOf(history.days).every((entry) => entry.commissionCredit === null)).toBe(true);
    });

    it("should not credit a prepaid future lesson in the history", async () => {
      await setCommission(borisId, 3000);
      const prepaid = await createPaidLesson({
        startTime: "2026-10-20T10:00:00Z",
        paymentDate: "2026-09-15T00:00:00Z",
        studentId: borisId,
        status: "SCHEDULED",
      });

      const history = (await getHistory(SEPTEMBER).expect(200)).body;
      const statistics = await getStatistics(SEPTEMBER);

      expect(entryOf(history.days, prepaid.id)?.commissionCredit).toBeNull();
      expect(history.summary.commissionTotal).toBe(0);
      expect(history.summary.commissionTotal).toBe(statistics.commissionWrittenOffSum);
    });
  });

  describe("after editing a lesson", () => {
    const sendLessonRequest = (method: "put" | "delete" | "get", lessonId: string) =>
      request(app)[method](`/api/lessons/${lessonId}`).set("Authorization", `Bearer ${authToken}`);

    it("should drop a payment moved out of the period from the same depth", async () => {
      const lessons = [];
      for (const day of [1, 2, 3, 4]) {
        lessons.push(await createPaidLesson({ startTime: `2026-09-0${day}T10:00:00Z` }));
      }
      const [first, , , fourth] = lessons;

      for (const lesson of [first, fourth]) {
        await sendLessonRequest("put", lesson.id)
          .send({ paymentDate: "2026-08-15T00:00:00.000Z" })
          .expect(200);
      }
      const res = await getHistory({ ...SEPTEMBER, through: "2026-09-03" }).expect(200);

      expect(res.body.days.map((day: HistoryDay) => day.date)).toEqual(["2026-09-03"]);
      expect(res.body.summary).toMatchObject({ total: 3000, count: 2 });
      expect(res.body.page).toEqual({ nextCursor: "2026-09-03", remainingCount: 1 });
    });

    it("should preserve both financial reports when paid lessons are deleted", async () => {
      const timezone = "Europe/Moscow";
      const period = {
        startDate: "2026-09-29T21:00:00.000Z",
        endDate: "2026-09-30T20:59:59.999Z",
      };
      const explicitDate = "2026-09-30T10:37:00.000Z";
      const legacyEffectiveDate = "2026-09-29T22:17:00.000Z";
      await setTaxPeriods([
        { startDate: SEPTEMBER.startDate, rate: 5 },
        { startDate: "2026-09-30T00:00:00.000Z", rate: 4 },
      ]);
      await setCommission(annaId, 1060.25);
      await setCommission(borisId, 300);
      const explicit = await createPaidLesson({
        startTime: "2026-10-03T10:00:00.000Z",
        paymentDate: explicitDate,
        receivedAmount: 1000,
        isTaxExempt: true,
      });
      const legacy = await createPaidLesson({
        startTime: legacyEffectiveDate,
        paymentDate: null,
        receivedAmount: 810.25,
      });
      const firstShare = await createPaidLesson({
        startTime: "2026-09-22T10:00:00.000Z",
        studentId: borisId,
        isPaid: false,
      });
      const secondShare = await createPaidLesson({
        startTime: "2026-09-25T10:00:00.000Z",
        studentId: borisId,
        isPaid: false,
      });
      const group = await request(app)
        .post("/api/payment-receipts")
        .set("Authorization", `Bearer ${authToken}`)
        .set("X-Timezone", timezone)
        .send({
          requestId: randomUUID(),
          studentId: borisId,
          date: "2026-09-30",
          amountKopecks: 120000,
          allocations: [firstShare, secondShare].map((lesson, index) => ({
            lessonId: lesson.id,
            expectedUpdatedAt: lesson.updatedAt.toISOString(),
            amountKopecks: [70000, 50000][index],
          })),
        })
        .expect(200);
      const groupId: string = group.body.receiptId;

      const readReports = async () => {
        const history: IncomeHistoryDto = (await getHistory(period, timezone).expect(200)).body;
        const statistics = await getStatistics(period, timezone);
        return {
          days: history.days,
          summaries: {
            history: history.summary,
            statistics: {
              total: statistics.paymentsInRangeSum,
              count: statistics.paymentsInRangeCount,
              refundTotal: statistics.refundsInRangeSum,
              refundCount: statistics.refundsInRangeCount,
              netTotal: statistics.netPaymentsInRangeSum,
              taxTotal: statistics.taxAmount,
              taxExemptTotal: statistics.taxExemptIncome,
              commissionTotal: statistics.commissionWrittenOffSum,
            },
          },
        };
      };

      const other = await createTutor();
      try {
        await request(app)
          .delete(`/api/lessons/${explicit.id}`)
          .set("Authorization", `Bearer ${other.token}`)
          .expect(404);
      } finally {
        await prisma.user.delete({ where: { id: other.id } });
      }

      const before = await readReports();
      const expected = {
        total: 3010.25,
        count: 3,
        refundTotal: 0,
        refundCount: 0,
        netTotal: 3010.25,
        taxTotal: 89,
        taxExemptTotal: 1000,
        commissionTotal: 1360.25,
      };
      expect(before.summaries).toEqual({ history: expected, statistics: expected });
      expect(before.days).toHaveLength(1);
      expect(before.days[0].entries).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: explicit.id, hasPaymentDate: true }),
          expect.objectContaining({ id: legacy.id, hasPaymentDate: false }),
          expect.objectContaining({ id: groupId, receivedAmount: 1200 }),
        ])
      );

      for (const lesson of [explicit, legacy, firstShare]) {
        await sendLessonRequest("delete", lesson.id).expect(200);
        await sendLessonRequest("get", lesson.id).expect(404, { error: "Урок не найден" });
        await sendLessonRequest("delete", lesson.id).expect(404);
      }

      const after = await readReports();
      expect(after.summaries).toEqual(before.summaries);
      expect(after.days.map(({ date }) => date)).toEqual(["2026-09-30"]);
      expect(after.days[0].entries).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: "receipt",
            receivedAmount: 1000,
            allocations: [
              expect.objectContaining({
                lessonId: null,
                lessonStartTime: explicit.startTime.toISOString(),
                receivedAmount: 1000,
                lessonPaymentCount: 1,
                hasPaymentDate: true,
                tax: { kind: "EXEMPT" },
                commissionCredit: 250,
              }),
            ],
          }),
          expect.objectContaining({
            kind: "receipt",
            receivedAmount: 810.25,
            allocations: [
              expect.objectContaining({
                lessonId: null,
                lessonStartTime: legacyEffectiveDate,
                receivedAmount: 810.25,
                lessonPaymentCount: 1,
                hasPaymentDate: false,
                tax: { kind: "TAXED", amount: 41, rate: 5 },
                commissionCredit: 810.25,
              }),
            ],
          }),
          expect.objectContaining({
            id: groupId,
            receivedAmount: 1200,
            allocations: [
              expect.objectContaining({
                lessonId: null,
                receivedAmount: 700,
                lessonPaymentCount: 1,
              }),
              expect.objectContaining({
                lessonId: secondShare.id,
                receivedAmount: 500,
                lessonPaymentCount: 1,
              }),
            ],
          }),
        ])
      );
      const preserved = await prisma.paymentReceipt.findMany({
        where: { tutorId: userId, id: { not: groupId } },
        orderBy: { receivedAt: "asc" },
        select: { receivedAt: true },
      });
      expect(preserved.map(({ receivedAt }) => receivedAt.toISOString())).toEqual([
        legacyEffectiveDate,
        explicitDate,
      ]);
    });
  });

  describe("receipts with lesson allocations", () => {
    const timezone = "Europe/Moscow";
    const paymentDate = "2026-09-30T00:00:00.000Z";
    const september = {
      startDate: "2026-08-31T21:00:00.000Z",
      endDate: "2026-09-30T20:59:59.999Z",
    };

    const mergeTwoPayments = async (
      originalPaymentDate = paymentDate,
      secondPaymentDate = originalPaymentDate
    ) => {
      const first = await createPaidLesson({
        startTime: "2026-10-03T10:00:00Z",
        paymentDate: originalPaymentDate,
        price: 1009,
      });
      const second = await createPaidLesson({
        startTime: "2026-10-05T10:00:00Z",
        paymentDate: secondPaymentDate,
        price: 1009,
      });

      const merged = await request(app)
        .post("/api/payment-receipts/merge")
        .set("Authorization", `Bearer ${authToken}`)
        .set("X-Timezone", timezone)
        .send({
          requestId: randomUUID(),
          date: "2026-09-30",
          amountKopecks: 201800,
          sources: [first, second].map((lesson) => ({
            kind: "single",
            id: lesson.id,
            revision: lesson.updatedAt.toISOString(),
            amountKopecks: 100900,
          })),
        })
        .expect(200);

      return { first, second, receiptId: merged.body.receiptId };
    };

    beforeEach(async () => {
      await setTaxPeriods([{ startDate: paymentDate, rate: 4 }]);
      await setCommission(annaId, 1500);
    });

    it("should count a grouped receipt once and preserve tax rounding, commission and the local period", async () => {
      const independent = await createPaidLesson({
        studentId: borisId,
        startTime: "2026-10-01T10:00:00Z",
        paymentDate,
        isTaxExempt: true,
      });
      const { first, second, receiptId } = await mergeTwoPayments();

      const history = (await getHistory(september, timezone).expect(200)).body;

      expect(history.summary).toEqual({
        total: 3518,
        count: 2,
        refundTotal: 0,
        refundCount: 0,
        netTotal: 3518,
        taxTotal: 80,
        taxExemptTotal: 1500,
        commissionTotal: 1500,
      });
      expect(history.days).toHaveLength(1);
      expect(history.days[0]).toMatchObject({
        date: "2026-09-30",
        total: 3518,
        taxTotal: 80,
        entries: [
          {
            kind: "receipt",
            id: receiptId,
            date: "2026-09-30",
            receivedAmount: 2018,
            allocations: [
              {
                lessonId: first.id,
                receivedAmount: 1009,
                commissionCredit: 1009,
                tax: { amount: 40 },
              },
              {
                lessonId: second.id,
                receivedAmount: 1009,
                commissionCredit: 491,
                tax: { amount: 40 },
              },
            ],
          },
          { kind: "single", id: independent.id, receivedAmount: 1500 },
        ],
      });
      expect(await getStatistics(september, timezone)).toMatchObject({
        paymentsInRangeSum: 3518,
        paymentsInRangeCount: 2,
        taxAmount: 80,
        taxExemptIncome: 1500,
        commissionWrittenOffSum: 1500,
      });

      const october = {
        startDate: "2026-09-30T21:00:00.000Z",
        endDate: "2026-10-31T20:59:59.999Z",
      };
      expect((await getHistory(october, timezone).expect(200)).body.summary.count).toBe(0);
      expect(await getStatistics(october, timezone)).toMatchObject({
        paymentsInRangeSum: 0,
        paymentsInRangeCount: 0,
        earnings: 3518,
      });
    });

    it("should preserve the tax from separate instants on the same local and UTC day", async () => {
      await mergeTwoPayments("2026-09-29T21:00:00.000Z", "2026-09-29T22:00:00.000Z");

      const history = (await getHistory(september, timezone).expect(200)).body;

      expect(history.summary).toMatchObject({ total: 2018, count: 1, taxTotal: 0 });
      expect(history.days[0]).toMatchObject({
        date: "2026-09-30",
        entries: [
          {
            allocations: [
              { tax: { kind: "OUTSIDE_PERIODS" } },
              { tax: { kind: "OUTSIDE_PERIODS" } },
            ],
          },
        ],
      });
      expect(await getStatistics(september, timezone)).toMatchObject({
        paymentsInRangeSum: 2018,
        paymentsInRangeCount: 1,
        taxAmount: 0,
      });
    });

    it("preserves source tax and commission across UTC midnight on the same local day", async () => {
      const { first, second, receiptId } = await mergeTwoPayments(
        "2026-09-30T00:00:00.000Z",
        "2026-09-29T22:00:00.000Z"
      );
      const history = (await getHistory(september, timezone).expect(200)).body;
      expect(history.summary).toMatchObject({
        total: 2018,
        count: 1,
        taxTotal: 40,
        commissionTotal: 1500,
      });
      const [receipt] = history.days[0].entries;
      expect(receipt.allocations).toMatchObject([
        { lessonId: first.id, commissionCredit: 491, tax: { kind: "TAXED", amount: 40 } },
        { lessonId: second.id, commissionCredit: 1009, tax: { kind: "OUTSIDE_PERIODS" } },
      ]);
      expect(await getStatistics(september, timezone)).toMatchObject({
        paymentsInRangeSum: 2018,
        paymentsInRangeCount: 1,
        taxAmount: 40,
        commissionWrittenOffSum: 1500,
      });

      await request(app)
        .patch(`/api/payment-receipts/${receiptId}`)
        .set("Authorization", `Bearer ${authToken}`)
        .set("X-Timezone", timezone)
        .send({
          requestId: randomUUID(),
          expectedRevision: receipt.revision,
          date: "2026-10-01",
          amountKopecks: 201800,
          allocations: receipt.allocations.map(({ allocationId }: { allocationId: string }) => ({
            allocationId,
            amountKopecks: 100900,
          })),
        })
        .expect(200);
      expect((await getHistory(september, timezone).expect(200)).body.summary.count).toBe(0);
      expect(
        (
          await getHistory(
            {
              startDate: "2026-09-30T21:00:00.000Z",
              endDate: "2026-10-01T20:59:59.999Z",
            },
            timezone
          ).expect(200)
        ).body.summary
      ).toMatchObject({ total: 2018, count: 1, taxTotal: 80 });
    });

    it("should preserve deleted allocations and their tax and fixed commission in the period", async () => {
      const { first, second, receiptId } = await mergeTwoPayments();

      await request(app)
        .delete(`/api/lessons/${first.id}`)
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      const history = (await getHistory(september, timezone).expect(200)).body;
      expect(history.summary).toMatchObject({
        total: 2018,
        count: 1,
        taxTotal: 80,
        commissionTotal: 1500,
      });
      const [receipt] = history.days[0].entries;
      expect(receipt.allocations).toMatchObject([
        { lessonId: null, receivedAmount: 1009, commissionCredit: 1009, tax: { amount: 40 } },
        { lessonId: second.id, receivedAmount: 1009, commissionCredit: 491, tax: { amount: 40 } },
      ]);
      expect(await getStatistics(september, timezone)).toMatchObject({
        paymentsInRangeSum: 2018,
        paymentsInRangeCount: 1,
        taxAmount: 80,
        commissionWrittenOffSum: 1500,
        commissionRemainingTotal: 0,
      });
      const detail = await request(app)
        .get(`/api/payment-receipts/${receiptId}`)
        .set("Authorization", `Bearer ${authToken}`)
        .set("X-Timezone", timezone)
        .expect(200);
      expect(detail.body).toEqual(receipt);

      await setCommission(annaId, 0);
      expect((await getHistory(september, timezone).expect(200)).body.summary.commissionTotal).toBe(
        1009
      );
      expect(await getStatistics(september, timezone)).toMatchObject({
        commissionWrittenOffSum: 1009,
        commissionRemainingTotal: 0,
      });

      await request(app)
        .delete(`/api/students/${annaId}`)
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);
      const afterDeletion = (await getHistory(september, timezone).expect(200)).body;
      expect(afterDeletion.summary).toMatchObject({ total: 2018, count: 1, taxTotal: 80 });
      expect(afterDeletion.days[0].entries[0]).toMatchObject({
        studentName: "Ученик удалён",
        allocations: [{ lessonId: null }, { lessonId: null }],
      });
    });

    it("reflects an individual change and bulk changes without rewriting the grouped receipt", async () => {
      const { first, second, receiptId } = await mergeTwoPayments();
      const ruleUrl = `/api/students/${annaId}/tax-rule`;
      const authorization = `Bearer ${authToken}`;

      const expectReports = async (taxTotal: number, taxExemptTotal: number) => {
        const history = (await getHistory(september, timezone).expect(200)).body;
        expect(history.summary).toEqual({
          total: 2018,
          count: 1,
          refundTotal: 0,
          refundCount: 0,
          netTotal: 2018,
          taxTotal,
          taxExemptTotal,
          commissionTotal: 1500,
        });
        expect(history.days).toHaveLength(1);
        const [day] = history.days;
        expect(day.date).toBe("2026-09-30");
        expect(day.entries).toHaveLength(1);
        const [receipt] = day.entries;
        expect(receipt).toMatchObject({ kind: "receipt", id: receiptId, receivedAmount: 2018 });
        expect(await getStatistics(september, timezone)).toMatchObject({
          paymentsInRangeSum: 2018,
          paymentsInRangeCount: 1,
          taxAmount: taxTotal,
          taxExemptIncome: taxExemptTotal,
          commissionWrittenOffSum: 1500,
        });
        return receipt;
      };

      const applyToAll = async (taxRule: LessonTaxMode, lessonIds: string[]) => {
        const { body } = await request(app)
          .get(`${ruleUrl}/preview`)
          .set("Authorization", authorization)
          .expect(200);
        const preview: TaxRulePreview = body;
        expect(preview.lessons.map(({ id }) => id).sort()).toEqual([...lessonIds].sort());

        const result = await request(app)
          .put(ruleUrl)
          .set("Authorization", authorization)
          .send({
            taxRule,
            expectedRuleRevision: preview.taxRuleRevision,
            includePaid: true,
            resetExceptions: true,
            lessons: preview.lessons.map(({ id, revision }) => ({ id, revision })),
            expectedChangedLessonCount: lessonIds.length,
            expectedAffectedPaymentCount: 1,
          })
          .expect(200);
        expect(result.body.affectedPaymentCount).toBe(1);
        expect(result.body.changedLessonIds.sort()).toEqual([...lessonIds].sort());
      };

      await request(app)
        .put(`/api/lessons/${first.id}`)
        .set("Authorization", authorization)
        .send({ taxChoice: "withoutTax" })
        .expect(200);
      await expectReports(40, 1009);

      await request(app)
        .put(`/api/lessons/${first.id}`)
        .set("Authorization", authorization)
        .send({ taxChoice: "withTax" })
        .expect(200);
      await expectReports(80, 0);

      await applyToAll("withoutTax", [first.id, second.id]);
      await expectReports(0, 2018);

      await request(app)
        .delete(`/api/lessons/${first.id}`)
        .set("Authorization", authorization)
        .expect(200);
      await applyToAll("withTax", [second.id]);

      const receipt = await expectReports(40, 1009);
      expect(receipt.allocations).toMatchObject([
        { lessonId: null, receivedAmount: 1009, commissionCredit: 1009, tax: { kind: "EXEMPT" } },
        {
          lessonId: second.id,
          receivedAmount: 1009,
          commissionCredit: 491,
          tax: { kind: "TAXED" },
        },
      ]);
    });
  });

  it("should require a token", async () => {
    await request(app).get("/api/statistics/income-history").expect(401);
  });

  it("should not show lessons of another tutor", async () => {
    const other = await createTutor();
    const otherStudent = await createStudent(other.id, "Чужой");
    try {
      await createPaidLesson({
        startTime: "2026-09-07T10:00:00Z",
        tutorId: other.id,
        studentId: otherStudent.id,
      });

      const res = await getHistory(SEPTEMBER).expect(200);

      expect(res.body.days).toEqual([]);
    } finally {
      await prisma.lesson.deleteMany({ where: { tutorId: other.id } });
      await prisma.student.deleteMany({ where: { tutorId: other.id } });
      await prisma.user.delete({ where: { id: other.id } });
    }
  });
});
