import { createPayment, createReportTutor, DECEMBER, NOVEMBER } from "./refundFixtures";
import type { ReportTutor } from "./refundFixtures";

describe("Refunds in income history", () => {
  let tutor: ReportTutor;
  beforeEach(async () => {
    tutor = await createReportTutor();
  });
  afterEach(async () => {
    await tutor.dispose();
  });

  it("counts a refund across deleted and live shares as one movement on a mixed day", async () => {
    const payment = await createPayment(tutor, [{ amount: 1200 }, { amount: 800, deleted: true }]);
    const refund = await payment.refund("2025-12-10", [100.01, 100]);
    await payment.refund("2025-12-10", [200, 200], true);
    await createPayment(tutor, [{ amount: 700 }], "2025-12-10");
    const history = await tutor.history(DECEMBER);
    expect(history.summary).toMatchObject({
      total: 700,
      count: 1,
      refundTotal: 200.01,
      refundCount: 1,
      netTotal: 499.99,
    });
    expect(history.days).toHaveLength(1);
    expect(history.days[0].total).toBe(499.99);
    expect(history.days[0].entries).toHaveLength(2);
    expect(history.days[0].entries).toContainEqual({
      kind: "refund",
      id: refund.id,
      date: "2025-12-10",
      receiptId: payment.id,
      studentId: tutor.studentId,
      studentName: "Анна",
      amount: 200.01,
    });
    expect(await tutor.details(payment.id)).toMatchObject({
      date: "2025-11-10",
      receivedAmount: 2000,
    });
  });

  it("counts all movements before paging, including a further day containing only refunds", async () => {
    const payment = await createPayment(tutor);
    await Promise.all(Array.from({ length: 49 }, () => payment.refund("2025-12-10", [0.1])));
    await payment.refund("2025-12-02", [0.2]);
    await payment.refund("2025-12-02", [0.2]);
    const first = await tutor.history(DECEMBER);
    expect(first.summary).toMatchObject({
      count: 0,
      total: 0,
      refundCount: 51,
      refundTotal: 5.3,
      netTotal: -5.3,
    });
    expect(first.page).toEqual({ nextCursor: "2025-12-10", remainingCount: 2 });
    expect(first.days).toHaveLength(1);
    expect(first.days[0].entries).toHaveLength(49);
    const rest = await tutor.history({ ...DECEMBER, before: "2025-12-10" });
    expect(rest.summary).toEqual(first.summary);
    expect(rest.days).toMatchObject([{ date: "2025-12-02", total: -0.4 }]);
    expect(rest.page).toEqual({ nextCursor: null, remainingCount: 0 });
    const reloaded = await tutor.history({ ...DECEMBER, through: "2025-12-02" });
    expect(reloaded.days).toEqual([...first.days, ...rest.days]);
    expect(reloaded.summary).toEqual(first.summary);
  });

  it("uses the same local month boundary in both reports and includes the last millisecond once", async () => {
    const payment = await createPayment(tutor);
    await payment.refund("2025-11-30T20:59:59.999Z", [100]);
    await payment.refund("2025-11-30T21:00:00.000Z", [200]);
    const zone = "Europe/Moscow";
    const moscowNovember = {
      startDate: "2025-10-31T21:00:00Z",
      endDate: "2025-11-30T20:59:59.999Z",
    };
    const moscowDecember = {
      startDate: "2025-11-30T21:00:00Z",
      endDate: "2025-12-31T20:59:59.999Z",
    };
    expect((await tutor.history(moscowNovember, zone)).days[0]).toMatchObject({
      date: "2025-11-30",
      total: -100,
    });
    expect((await tutor.history(moscowDecember, zone)).days).toMatchObject([
      { date: "2025-12-01", total: -200 },
    ]);
    expect((await tutor.statistics(moscowNovember, zone)).refundsInRangeSum).toBe(100);
    expect((await tutor.statistics(moscowDecember, zone)).refundsInRangeSum).toBe(200);
    expect((await tutor.history(NOVEMBER)).summary.refundTotal).toBe(300);
    expect((await tutor.history(DECEMBER)).days).toEqual([]);
  });

  it("falls back to the same UTC boundary when the timezone header is invalid", async () => {
    const payment = await createPayment(tutor);
    await payment.refund("2025-11-30T23:59:59.999Z", [100]);
    const zone = "Mars/Phobos";
    expect((await tutor.history(NOVEMBER, zone)).summary.refundTotal).toBe(100);
    expect((await tutor.statistics(NOVEMBER, zone)).refundsInRangeSum).toBe(100);
  });
});
