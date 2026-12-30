import { randomUUID } from "node:crypto";
import type { Lesson, Prisma } from "@prisma/client";
import { prisma } from "../../../lib/prisma";
import type { TaxRulePreview } from "../../../types";
import { BOTH_MONTHS, createReportTutor, DECEMBER, NOVEMBER } from "./refundFixtures";
import type { ReportTutor } from "./refundFixtures";

const startTime = new Date("2025-11-12T12:00:00Z");
const endTime = new Date("2025-11-12T13:00:00Z");

describe("Reports for multiple payments of a lesson", () => {
  let tutor: ReportTutor;

  const lesson = (overrides: Partial<Prisma.LessonUncheckedCreateInput> = {}) =>
    prisma.lesson.create({
      data: {
        tutorId: tutor.id,
        studentId: tutor.studentId,
        status: "COMPLETED",
        price: 3000,
        startTime,
        endTime,
        ...overrides,
      },
    });

  const share = (row: Lesson, amount: number, isTaxExempt?: boolean) => ({
    lessonId: row.id,
    expectedUpdatedAt: row.updatedAt.toISOString(),
    amountKopecks: amount * 100,
    ...(isTaxExempt === undefined ? {} : { isTaxExempt }),
  });

  const pay = async (date: string, allocations: ReturnType<typeof share>[], standalone = false) => {
    const { body } = await tutor
      .post("/payment-receipts")
      .send({
        requestId: randomUUID(),
        studentId: tutor.studentId,
        date,
        standalone,
        amountKopecks: allocations.reduce((sum, item) => sum + item.amountKopecks, 0),
        allocations,
      })
      .expect(200);
    return String(body.receiptId);
  };

  const refresh = (id: string) => prisma.lesson.findUniqueOrThrow({ where: { id } });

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
    await prisma.student.update({
      where: { id: tutor.studentId },
      data: { commissionAmount: 2500 },
    });
  });

  afterEach(async () => {
    await tutor.dispose();
  });

  it("reports amounts, tax, commission, debt and refunds by payment without double counting", async () => {
    const row = await lesson();
    const first = await pay("2025-11-10", [share(row, 2200, true)], true);

    expect(await tutor.statistics(NOVEMBER)).toMatchObject({
      earnings: 2200,
      paymentsInRangeSum: 2200,
      paymentsInRangeCount: 1,
      taxAmount: 0,
      taxExemptIncome: 2200,
      unpaidDebtSum: 800,
      unpaidDebtCount: 1,
      unpaidDebtOver24hSum: 800,
      unpaidDebtOver24hCount: 1,
      commissionWrittenOffSum: 2200,
      commissionRemainingTotal: 300,
    });

    const second = await pay("2025-12-03", [share(await refresh(row.id), 800, false)], true);
    expect(await tutor.statistics(NOVEMBER)).toMatchObject({
      earnings: 3000,
      paymentsInRangeSum: 2200,
      paymentsInRangeCount: 1,
      taxAmount: 0,
      taxExemptIncome: 2200,
      unpaidDebtSum: 0,
      unpaidDebtCount: 0,
      commissionWrittenOffSum: 2200,
      commissionRemainingTotal: 0,
    });
    expect(await tutor.statistics(DECEMBER)).toMatchObject({
      earnings: 0,
      paymentsInRangeSum: 800,
      paymentsInRangeCount: 1,
      taxAmount: 48,
      taxExemptIncome: 0,
      commissionWrittenOffSum: 300,
    });
    expect(await tutor.statistics(BOTH_MONTHS)).toMatchObject({
      completedLessons: 1,
      averageLessonPrice: 3000,
      earnings: 3000,
      paymentsInRangeSum: 3000,
      paymentsInRangeCount: 2,
      commissionWrittenOffSum: 2500,
    });
    const history = await tutor.history(BOTH_MONTHS);
    expect(history.summary).toMatchObject({
      total: 3000,
      count: 2,
      taxTotal: 48,
      taxExemptTotal: 2200,
      commissionTotal: 2500,
    });
    expect(history.days).toMatchObject([
      { date: "2025-12-03", entries: [{ id: second, receivedAmount: 800 }] },
      { date: "2025-11-10", entries: [{ id: first, receivedAmount: 2200 }] },
    ]);
    expect((await tutor.get(`/lessons/${row.id}`).expect(200)).body.lesson).toMatchObject({
      receivedAmount: 3000,
      commissionCredit: { amount: 2500, state: "FACT" },
    });

    const firstReceipt = await tutor.details(first);
    const secondReceipt = await tutor.details(second);
    expect(firstReceipt.allocations).toMatchObject([
      {
        lessonId: row.id,
        receivedAmount: 2200,
        isTaxExempt: true,
        taxIndependent: true,
        lessonPaymentCount: 2,
        tax: { kind: "EXEMPT" },
        commissionCredit: 2200,
      },
    ]);
    expect(secondReceipt.allocations).toMatchObject([
      {
        lessonId: row.id,
        receivedAmount: 800,
        isTaxExempt: false,
        taxIndependent: true,
        lessonPaymentCount: 2,
        tax: { kind: "TAXED", amount: 48, rate: 6 },
        commissionCredit: 300,
      },
    ]);

    // Refunds revise the original allocation's tax. They remain their own dated movement.
    await tutor
      .post("/payment-receipts/refunds")
      .send({
        kind: "receipt",
        id: second,
        requestId: randomUUID(),
        expectedRevision: secondReceipt.revision,
        date: "2025-12-05",
        amountKopecks: 10000,
        allocations: [
          { allocationId: secondReceipt.allocations[0].allocationId, amountKopecks: 10000 },
        ],
      })
      .expect(200);
    expect(await tutor.statistics(DECEMBER)).toMatchObject({
      earnings: -100,
      paymentsInRangeSum: 800,
      refundsInRangeSum: 100,
      netPaymentsInRangeSum: 700,
      taxAmount: 42,
      commissionWrittenOffSum: 300,
    });
    expect(await tutor.statistics(NOVEMBER)).toMatchObject({
      unpaidDebtSum: 0,
      unpaidDebtCount: 0,
    });
    expect((await tutor.history(BOTH_MONTHS)).summary).toMatchObject({
      total: 3000,
      refundTotal: 100,
      netTotal: 2900,
      taxTotal: 42,
      commissionTotal: 2500,
    });

    // Deletion preserves both financial records and their separate tax/commission values.
    await tutor.put(`/lessons/${row.id}`).send({ isTaxExempt: true }).expect(200);
    await tutor.delete(`/lessons/${row.id}`).expect(200);
    expect((await tutor.details(first)).allocations).toMatchObject([
      {
        lessonId: null,
        isTaxExempt: true,
        taxIndependent: true,
        lessonPaymentCount: 2,
        commissionCredit: 2200,
      },
    ]);
    expect((await tutor.details(second)).allocations).toMatchObject([
      {
        lessonId: null,
        isTaxExempt: false,
        taxIndependent: true,
        lessonPaymentCount: 2,
        commissionCredit: 300,
        refundedAmount: 100,
        tax: { kind: "TAXED", amount: 42, rate: 6 },
      },
    ]);
    expect(await tutor.statistics(BOTH_MONTHS)).toMatchObject({
      completedLessons: 0,
      earnings: 0,
      paymentsInRangeSum: 3000,
      paymentsInRangeCount: 2,
      refundsInRangeSum: 100,
      commissionWrittenOffSum: 2500,
    });
    expect((await tutor.history(BOTH_MONTHS)).summary).toMatchObject({
      count: 2,
      total: 3000,
      refundCount: 1,
      refundTotal: 100,
      netTotal: 2900,
      taxTotal: 42,
      taxExemptTotal: 2200,
      commissionTotal: 2500,
    });
    await prisma.user.update({ where: { id: tutor.id }, data: { taxEnabled: false } });
    expect((await tutor.details(second)).allocations).toMatchObject([
      { isTaxExempt: false, taxIndependent: true, tax: null },
    ]);
  });

  it("keeps both shares identifiable in income history after deleting a fully paid lesson", async () => {
    const row = await lesson({ price: 1000 });
    const first = await pay("2025-11-10", [share(row, 200, true)], true);
    const second = await pay("2025-12-03", [share(await refresh(row.id), 800, false)], true);

    await tutor.delete(`/lessons/${row.id}`).expect(200);

    expect((await tutor.history(BOTH_MONTHS)).days).toMatchObject([
      {
        date: "2025-12-03",
        entries: [
          {
            id: second,
            allocations: [
              { lessonId: null, price: 1000, receivedAmount: 800, lessonPaymentCount: 2 },
            ],
          },
        ],
      },
      {
        date: "2025-11-10",
        entries: [
          {
            id: first,
            allocations: [
              { lessonId: null, price: 1000, receivedAmount: 200, lessonPaymentCount: 2 },
            ],
          },
        ],
      },
    ]);
  });

  it("includes only the actual expected remainder and keeps old paid shortfalls closed", async () => {
    const row = await lesson();
    const legacy = await lesson({ isPaid: true, receivedAmount: 2200 });
    await lesson({ price: 1000 });
    await lesson({ price: 0 });
    await lesson({ price: null });
    const first = await pay("2025-11-10", [share(row, 2200, true)]);
    const receipt = await tutor.details(first);
    expect(await tutor.statistics(NOVEMBER)).toMatchObject({
      unpaidDebtSum: 1800,
      unpaidDebtCount: 2,
    });
    await tutor
      .post("/payment-receipts/refunds")
      .send({
        kind: "receipt",
        id: first,
        requestId: randomUUID(),
        expectedRevision: receipt.revision,
        date: "2025-11-20",
        amountKopecks: 20001,
        allocations: [{ allocationId: receipt.allocations[0].allocationId, amountKopecks: 20001 }],
      })
      .expect(200);
    expect(await tutor.statistics(NOVEMBER)).toMatchObject({
      unpaidDebtSum: 2000.01,
      unpaidDebtCount: 2,
      unpaidDebtOver24hSum: 2000.01,
    });
    const refunded = await tutor.details(first);
    await tutor
      .post(`/payment-receipts/${first}/refunds/${refunded.refunds[0].id}/void`)
      .send({
        requestId: randomUUID(),
        confirmed: true,
        expectedRevision: refunded.revision,
      })
      .expect(200);
    expect(await tutor.statistics(NOVEMBER)).toMatchObject({
      unpaidDebtSum: 1800,
      unpaidDebtCount: 2,
      refundsInRangeSum: 0,
    });
    await tutor.put(`/lessons/${row.id}`).send({ paymentRemainderExpected: false }).expect(200);
    expect(await tutor.statistics(NOVEMBER)).toMatchObject({
      unpaidDebtSum: 1000,
      unpaidDebtCount: 1,
    });
    await tutor.put(`/lessons/${legacy.id}`).send({ paymentRemainderExpected: true }).expect(200);
    expect(await tutor.statistics(NOVEMBER)).toMatchObject({
      unpaidDebtSum: 1800,
      unpaidDebtCount: 2,
    });
    await tutor.put(`/lessons/${legacy.id}`).send({ price: 2200 }).expect(200);
    expect(await tutor.statistics(NOVEMBER)).toMatchObject({
      unpaidDebtSum: 1000,
      unpaidDebtCount: 1,
    });
  });

  it("previews all payments, counts each affected dependent receipt once and preserves independent tax", async () => {
    const split = await lesson();
    const first = await pay("2025-11-10", [share(split, 2200, true)], true);
    const second = await pay("2025-12-03", [share(await refresh(split.id), 800, false)], true);
    const grouped = await lesson({ price: 1000 });
    const other = await lesson({ price: 500 });
    const receipt = await pay("2025-11-12", [share(grouped, 1000), share(other, 500)]);
    const preview = (await tutor.get(`/students/${tutor.studentId}/tax-rule/preview`).expect(200))
      .body as TaxRulePreview;
    expect(preview.lessons.find(({ id }) => id === split.id)?.payment).toMatchObject({
      kind: "receipts",
      receivedAmount: 3000,
      receipts: [
        { receiptId: first, receivedAmount: 2200, taxIndependent: true },
        { receiptId: second, receivedAmount: 800, taxIndependent: true },
      ],
    });
    expect(preview.lessons.find(({ id }) => id === grouped.id)?.payment).toMatchObject({
      kind: "receipt",
      receiptId: receipt,
      receivedAmount: 1000,
    });
    const command = {
      taxRule: "withoutTax",
      expectedRuleRevision: preview.taxRuleRevision,
      includePaid: true,
      resetExceptions: false,
      lessons: preview.lessons.map(({ id, revision }) => ({ id, revision })),
      expectedChangedLessonCount: 3,
      expectedAffectedPaymentCount: 1,
    };
    await tutor
      .put(`/students/${tutor.studentId}/tax-rule`)
      .send({ ...command, expectedAffectedPaymentCount: 3 })
      .expect(409);
    const { body } = await tutor
      .put(`/students/${tutor.studentId}/tax-rule`)
      .send(command)
      .expect(200);
    expect(body).toMatchObject({ affectedPaymentCount: 1 });
    expect((await tutor.details(first)).allocations).toMatchObject([
      { isTaxExempt: true, taxIndependent: true },
    ]);
    expect((await tutor.details(second)).allocations).toMatchObject([
      { isTaxExempt: false, taxIndependent: true },
    ]);
    expect((await tutor.details(receipt)).allocations).toMatchObject([
      { isTaxExempt: true, taxIndependent: false },
      { isTaxExempt: true, taxIndependent: false },
    ]);
    expect(await tutor.statistics(BOTH_MONTHS)).toMatchObject({
      taxAmount: 48,
      taxExemptIncome: 3700,
    });
  });
});
