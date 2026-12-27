import { prisma } from "../../../lib/prisma";
import {
  BOTH_MONTHS,
  createPayment,
  createReportTutor,
  DECEMBER,
  NOVEMBER,
} from "./refundFixtures";
import type { ReportTutor } from "./refundFixtures";

describe("Refunds in lesson statistics", () => {
  let tutor: ReportTutor;
  beforeEach(async () => {
    tutor = await createReportTutor();
  });
  afterEach(async () => {
    await tutor.dispose();
  });

  it("separates earnings for past lessons from the average and reconciles each period with history", async () => {
    const payment = await createPayment(tutor);
    await payment.refund("2025-12-05", [300]);
    await payment.refund("2025-12-06", [200], true);
    for (const [period, paid, returned, net, average] of [
      [NOVEMBER, 1000, 0, 1000, 1000],
      [DECEMBER, 0, 300, -300, 0],
      [BOTH_MONTHS, 1000, 300, 700, 700],
    ] as const) {
      const stats = await tutor.statistics(period);
      expect(stats).toMatchObject({
        paymentsInRangeSum: paid,
        paymentsInRangeCount: Number(paid > 0),
        refundsInRangeSum: returned,
        refundsInRangeCount: Number(returned > 0),
        netPaymentsInRangeSum: net,
        earnings: net,
        averageLessonPrice: average,
      });
      expect((await tutor.history(period)).summary).toMatchObject({
        count: stats.paymentsInRangeCount,
        total: paid,
        refundCount: stats.refundsInRangeCount,
        refundTotal: returned,
        netTotal: net,
      });
    }
    await createPayment(tutor, [{ amount: 800 }], "2025-12-12");
    expect(await tutor.statistics(DECEMBER)).toMatchObject({
      earnings: 500,
      averageLessonPrice: 800,
    });
    await payment.refund("2025-12-20", [700]);
    expect(await tutor.statistics(DECEMBER)).toMatchObject({
      refundsInRangeSum: 1000,
      refundsInRangeCount: 2,
      earnings: -200,
      averageLessonPrice: 800,
    });
    expect(await tutor.statistics(BOTH_MONTHS)).toMatchObject({
      earnings: 800,
      averageLessonPrice: 400,
    });
  });

  it("subtracts advances, same-day and later returns once and includes unpaid lessons only in the divisor", async () => {
    const payment = await createPayment(tutor, [
      { amount: 1200, price: 1000, start: "2025-12-09T14:00:00Z" },
    ]);
    await payment.refund("2025-11-25", [300]);
    await payment.refund("2025-12-09T19:00:00Z", [100.02]);
    await payment.refund("2025-12-10", [200]);
    await prisma.lesson.create({
      data: {
        tutorId: tutor.id,
        studentId: tutor.studentId,
        price: 900,
        status: "COMPLETED",
        startTime: new Date("2025-12-11T12:00:00Z"),
        endTime: new Date("2025-12-11T13:00:00Z"),
      },
    });
    expect(await tutor.statistics(NOVEMBER)).toMatchObject({
      earnings: 0,
      netPaymentsInRangeSum: 900,
    });
    expect(
      await tutor.statistics({
        startDate: "2025-12-09T00:00:00Z",
        endDate: "2025-12-09T23:59:59.999Z",
      })
    ).toMatchObject({ earnings: 799.98, averageLessonPrice: 799.98 });
    expect(await tutor.statistics(DECEMBER)).toMatchObject({
      earnings: 599.98,
      averageLessonPrice: 299.99,
      completedLessons: 2,
      unpaidDebtSum: 900,
      unpaidDebtCount: 1,
    });
  });

  it("keeps the active advance independent of the period and excludes cancelled or deleted shares from earnings", async () => {
    const payment = await createPayment(tutor, [
      { amount: 1200 },
      { amount: 800, deleted: true },
      { amount: 1000, status: "CANCELLED" },
      { amount: 1000, start: "2099-01-03", status: "SCHEDULED" },
    ]);
    await payment.refund("2025-11-20", [300, 800, 200, 300]);
    await payment.refund("2025-12-20", [0, 0, 300, 100]);
    await payment.refund("2025-12-21", [0, 0, 0, 200], true);
    expect(await tutor.statistics(NOVEMBER)).toMatchObject({
      prepaidIncome: 600,
      earnings: 900,
      averageLessonPrice: 900,
      paymentsInRangeSum: 4000,
      refundsInRangeSum: 1600,
      refundsInRangeCount: 1,
      upcomingIncome: 0,
      unpaidDebtSum: 0,
    });
    expect(await tutor.statistics(DECEMBER)).toMatchObject({
      prepaidIncome: 600,
      earnings: 0,
      refundsInRangeSum: 400,
    });
    await payment.refund("2025-12-22", [0, 0, 0, 600]);
    expect((await tutor.statistics(NOVEMBER)).prepaidIncome).toBe(0);
  });

  it("assigns the commission to the receipt month when its inferred source date differs", async () => {
    await prisma.student.update({
      where: { id: tutor.studentId },
      data: { commissionAmount: 1000 },
    });
    const receipt = await createPayment(
      tutor,
      [{ amount: 1000, sourcePaymentDate: "2025-10-31T21:30:00Z" }],
      "2025-11-01T00:00:00Z"
    );
    await prisma.lesson.updateMany({ where: { tutorId: tutor.id }, data: { paymentDate: null } });
    await prisma.paymentAllocation.updateMany({
      where: { receiptId: receipt.id },
      data: { hasPaymentDate: false },
    });
    const october = { startDate: "2025-10-01T00:00:00Z", endDate: "2025-10-31T23:59:59.999Z" };
    expect((await tutor.statistics(october)).commissionWrittenOffSum).toBe(0);
    expect((await tutor.statistics(NOVEMBER)).commissionWrittenOffSum).toBe(1000);
    expect((await tutor.history(NOVEMBER)).summary.commissionTotal).toBe(1000);
  });

  it("preserves gross commission and paid status after a full refund", async () => {
    await prisma.student.update({
      where: { id: tutor.studentId },
      data: { commissionAmount: 1500 },
    });
    const payment = await createPayment(tutor);
    await payment.refund("2025-11-15", [1000]);
    expect(await tutor.statistics(NOVEMBER)).toMatchObject({
      unpaidDebtCount: 0,
      completedLessons: 1,
      earnings: 0,
      commissionWrittenOffSum: 1000,
      commissionRemainingTotal: 500,
    });
    expect((await tutor.history(NOVEMBER)).summary).toMatchObject({
      netTotal: 0,
      commissionTotal: 1000,
    });
  });
});
