import { randomUUID } from "node:crypto";
import { prisma } from "../../../lib/prisma";
import { createPayment, createReportTutor, DECEMBER, NOVEMBER } from "./refundFixtures";
import type { ReportTutor } from "./refundFixtures";

describe("Refunds in receipt details", () => {
  let tutor: ReportTutor;
  beforeEach(async () => {
    tutor = await createReportTutor();
  });
  afterEach(async () => {
    await tutor.dispose();
  });

  it("keeps a single legacy payment in its original month with the same details as the receipt endpoint", async () => {
    const lesson = await prisma.lesson.create({
      data: {
        tutorId: tutor.id,
        studentId: tutor.studentId,
        startTime: new Date("2025-11-16T11:00:00Z"),
        endTime: new Date("2025-11-16T12:00:00Z"),
        status: "COMPLETED",
        isPaid: true,
        price: 1000,
        receivedAmount: 1000,
        paymentDate: null,
      },
    });
    const { body } = await tutor
      .post("/payment-receipts/refunds")
      .send({
        requestId: randomUUID(),
        kind: "single",
        id: lesson.id,
        expectedRevision: lesson.updatedAt.toISOString(),
        date: "2025-12-03",
        amountKopecks: 30001,
        allocations: [{ allocationId: lesson.id, amountKopecks: 30001 }],
      })
      .expect(200);
    const receipt = await tutor.details(body.receiptId);
    expect(receipt).toMatchObject({
      kind: "receipt",
      date: "2025-11-16",
      isStandalone: true,
      receivedAmount: 1000,
      allocations: [
        {
          lessonId: lesson.id,
          receivedAmount: 1000,
          refundedAmount: 300.01,
          hasPaymentDate: false,
        },
      ],
      refunds: [{ date: "2025-12-03", amount: 300.01, allocations: [{ amount: 300.01 }] }],
    });
    expect(receipt.refunds[0].allocations[0].allocationId).toBe(
      receipt.allocations[0].allocationId
    );
    const november = await tutor.history(NOVEMBER);
    expect(november.days[0].entries).toEqual([receipt]);
    expect(november.summary).toMatchObject({ count: 1, total: 1000 });
  });

  it("limits both linked lookups and all-time allocation totals to active movements of this tutor", async () => {
    const payment = await createPayment(tutor, [{ amount: 1200 }, { amount: 800, deleted: true }]);
    await payment.refund("2025-12-01", [100, 400]);
    await payment.refund("2025-12-02", [200, 0], true);
    await payment.refund("2025-12-03", [100.01, 400]);
    const receipt = await tutor.details(payment.id);
    expect(receipt.isStandalone).toBe(false);
    expect(receipt.refunds.map(({ date, amount }) => ({ date, amount }))).toEqual([
      { date: "2025-12-03", amount: 500.01 },
      { date: "2025-12-01", amount: 500 },
    ]);
    expect(receipt.allocations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ receivedAmount: 1200, refundedAmount: 200.01 }),
        expect.objectContaining({ lessonId: null, receivedAmount: 800, refundedAmount: 800 }),
      ])
    );
    expect(receipt.allocations.find(({ lessonId }) => lessonId === null)).not.toHaveProperty(
      "lessonPaymentCount"
    );
    expect((await tutor.history(NOVEMBER)).days[0].entries).toEqual([receipt]);
    const other = await createReportTutor();
    try {
      await other.get(`/payment-receipts/${payment.id}`).expect(404);
      expect((await other.history(DECEMBER)).days).toEqual([]);
      expect((await other.statistics(DECEMBER)).refundsInRangeSum).toBe(0);
    } finally {
      await other.dispose();
    }
  });
});
