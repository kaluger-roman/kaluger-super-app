import { prisma } from "../../../lib/prisma";
import {
  BOTH_MONTHS,
  createPayment,
  createReportTutor,
  DECEMBER,
  NOVEMBER,
} from "./refundFixtures";
import type { ReportTutor } from "./refundFixtures";

describe("Refunds in tax estimates", () => {
  let tutor: ReportTutor;
  beforeEach(async () => {
    tutor = await createReportTutor();
    await prisma.user.update({
      where: { id: tutor.id },
      data: {
        taxEnabled: true,
        taxRatePeriods: {
          create: [
            { startDate: new Date("2025-11-01"), rate: 4 },
            { startDate: new Date("2025-12-01"), rate: 6 },
          ],
        },
      },
    });
  });
  afterEach(async () => {
    await tutor.dispose();
  });

  it("uses the original rate on each balance and shows gross exempt payments for deleted shares", async () => {
    const payment = await createPayment(tutor, [
      { amount: 1200 },
      { amount: 800, exempt: true, deleted: true },
    ]);
    await payment.refund("2025-12-01", [300, 800]);
    await payment.refund("2025-12-05", [100], true);
    expect(await tutor.statistics(NOVEMBER)).toMatchObject({
      taxAmount: 36,
      taxBreakdown: [{ earnings: 900, tax: 36, rate: 4 }],
      taxExemptIncome: 800,
    });
    const history = await tutor.history(NOVEMBER);
    expect(history.summary).toMatchObject({ taxTotal: 36, taxExemptTotal: 800 });
    expect(history.days[0].taxTotal).toBe(36);
    expect((await tutor.details(payment.id)).allocations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ tax: { kind: "TAXED", amount: 36, rate: 4 } }),
        expect.objectContaining({ lessonId: null, tax: { kind: "EXEMPT" } }),
      ])
    );
    expect(await tutor.statistics(DECEMBER)).toMatchObject({
      taxAmount: 0,
      taxExemptIncome: 0,
      refundsInRangeSum: 1100,
    });
    expect((await tutor.history(DECEMBER)).summary).toMatchObject({
      taxTotal: 0,
      taxExemptTotal: 0,
      refundTotal: 1100,
    });
    await payment.refund("2025-12-08", [900]);
    for (const period of [NOVEMBER, DECEMBER, BOTH_MONTHS]) {
      expect((await tutor.statistics(period)).taxAmount).toBe(0);
      expect((await tutor.history(period)).summary.taxTotal).toBe(0);
    }
  });

  it.each([
    [10, 10],
    [20, 0],
  ])("rounds once on the final balance after %i and %i rubles", async (first, second) => {
    const payment = await createPayment(tutor, [{ amount: 100 }]);
    await payment.refund("2025-12-01", [first]);
    if (second) await payment.refund("2025-12-01", [second]);
    expect((await tutor.statistics(NOVEMBER)).taxAmount).toBe(3);
    expect((await tutor.history(NOVEMBER)).summary.taxTotal).toBe(3);
  });

  it("rounds an exact half ruble up at a fractional rate after a refund", async () => {
    await prisma.taxRatePeriod.updateMany({
      where: { userId: tutor.id, startDate: new Date("2025-11-01") },
      data: { rate: 4.6 },
    });
    const payment = await createPayment(tutor, [{ amount: 1000 }]);
    await payment.refund("2025-12-01", [250]);
    expect((await tutor.statistics(NOVEMBER)).taxAmount).toBe(35);
    expect((await tutor.history(NOVEMBER)).summary.taxTotal).toBe(35);
    expect((await tutor.details(payment.id)).allocations[0].tax).toEqual({
      kind: "TAXED",
      rate: 4.6,
      amount: 35,
    });
  });

  it("keeps kopecks exact when totaling taxable balances and rounds by allocation", async () => {
    const payment = await createPayment(tutor, [{ amount: 1 }, { amount: 1 }]);
    await payment.refund("2025-12-02", [0.9, 0.8]);
    expect((await tutor.statistics(NOVEMBER)).taxBreakdown).toEqual([
      { rate: 4, earnings: 0.3, tax: 0 },
    ]);
    const split = await createPayment(tutor, [{ amount: 20 }, { amount: 20 }]);
    await split.refund("2025-12-02", [7.5, 7.5]);
    expect((await tutor.statistics(NOVEMBER)).taxAmount).toBe(2);
    expect((await tutor.history(NOVEMBER)).summary.taxTotal).toBe(2);
  });

  it("respects the effective date of a payment without an explicit date and the pre-rate marker", async () => {
    const payment = await createPayment(
      tutor,
      [
        { amount: 1000, sourcePaymentDate: "2025-10-31T23:15:00Z", deleted: true },
        { amount: 1000, start: "2025-12-06" },
      ],
      "2025-11-01T00:01:00Z"
    );
    await prisma.paymentAllocation.updateMany({
      where: { receiptId: payment.id, lessonId: { not: null } },
      data: { sourcePaymentDate: new Date("2025-11-01T00:01:00Z"), hasPaymentDate: false },
    });
    await payment.refund("2025-12-05", [100, 300]);
    const zone = "Europe/Moscow";
    const period = { startDate: "2025-10-31T21:00:00Z", endDate: "2025-11-30T20:59:59.999Z" };
    const stats = await tutor.statistics(period, zone);
    expect(stats.taxBreakdown).toEqual([
      { rate: 0, isOutsidePeriods: true, earnings: 900, tax: 0 },
      { rate: 4, earnings: 700, tax: 28 },
    ]);
    const history = await tutor.history(period, zone);
    expect(history.summary.taxTotal).toBe(28);
    expect(history.days[0].entries[0]).toMatchObject({
      allocations: [
        { tax: { kind: "OUTSIDE_PERIODS" } },
        { hasPaymentDate: false, tax: { kind: "TAXED", amount: 28, rate: 4 } },
      ],
    });
    await prisma.user.update({ where: { id: tutor.id }, data: { taxEnabled: false } });
    expect(await tutor.statistics(BOTH_MONTHS)).toMatchObject({
      refundsInRangeSum: 400,
      taxAmount: null,
      taxBreakdown: null,
      taxExemptIncome: null,
    });
    const disabled = await tutor.history(BOTH_MONTHS);
    expect(disabled.summary).toMatchObject({
      refundTotal: 400,
      taxTotal: null,
      taxExemptTotal: null,
    });
    expect(disabled.days.every((day) => day.taxTotal === null)).toBe(true);
    expect((await tutor.details(payment.id)).allocations.every(({ tax }) => tax === null)).toBe(
      true
    );
  });
});
