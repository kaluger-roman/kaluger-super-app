import { randomUUID } from "node:crypto";
import { prisma } from "../../../lib/prisma";
import type { IncomeHistoryReceiptDto } from "../../../types";
import { createPaymentTutor, makeLesson } from "./fixtures";
import type { PaymentTutor } from "./fixtures";

describe("merging and splitting payment receipts", () => {
  let tutor: PaymentTutor;
  let otherTutor: PaymentTutor;

  beforeEach(async () => {
    [tutor, otherTutor] = await Promise.all([createPaymentTutor(), createPaymentTutor()]);
  });

  afterEach(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [tutor.id, otherTutor.id] } } });
  });

  it("merges a dated payment and a legacy payment without a date, then splits them on their respective dates", async () => {
    const first = await makeLesson(tutor, "2026-11-30T10:00:00Z", {
      isPaid: true,
      paymentDate: new Date("2026-11-30T00:00:00Z"),
      receivedAmount: 1200,
    });
    const second = await makeLesson(tutor, "2026-12-03T10:00:00Z", {
      isPaid: true,
      receivedAmount: 1800,
    });
    const foreign = await makeLesson(otherTutor, "2026-12-03T10:00:00Z", {
      isPaid: true,
      receivedAmount: 1800,
    });
    const sources = [first, second].map((lesson, index) => ({
      kind: "single",
      id: lesson.id,
      revision: lesson.updatedAt.toISOString(),
      amountKopecks: index === 0 ? 120000 : 180001,
    }));
    const command = { requestId: randomUUID(), date: "2026-11-30", amountKopecks: 300001, sources };
    await tutor
      .post("/payment-receipts/merge")
      .send({
        ...command,
        sources: [
          sources[0],
          { ...sources[1], id: foreign.id, revision: foreign.updatedAt.toISOString() },
        ],
      })
      .expect(404);

    const merged = await tutor.post("/payment-receipts/merge").send(command).expect(200);
    const receiptId = String(merged.body.receiptId);
    const { body } = await tutor.get(`/payment-receipts/${receiptId}`).expect(200);
    const receipt: IncomeHistoryReceiptDto = body;
    expect(receipt).toMatchObject({ date: "2026-11-30", receivedAmount: 3000.01 });
    const dates = receipt.allocations.map(({ allocationId, lessonId }) => ({
      allocationId,
      date: lessonId === first.id ? "2026-11-30" : "2026-12-03",
    }));
    const split = { requestId: randomUUID(), expectedRevision: receipt.revision, dates };
    await otherTutor.post(`/payment-receipts/${receiptId}/split`).send(split).expect(404);
    const result = await tutor.post(`/payment-receipts/${receiptId}/split`).send(split).expect(200);
    await tutor.post(`/payment-receipts/${receiptId}/split`).send(split).expect(200, result.body);
    await tutor.get(`/payment-receipts/${receiptId}`).expect(404);
    const rows = await prisma.paymentReceipt.findMany({
      where: { tutorId: tutor.id },
      orderBy: { receivedAt: "asc" },
      include: { allocations: true },
    });
    expect(
      rows.map((row) => [
        row.receivedAt.toISOString(),
        row.amount.toNumber(),
        row.allocations[0].lessonId,
      ])
    ).toEqual([
      ["2026-11-30T00:00:00.000Z", 1200, first.id],
      ["2026-12-03T00:00:00.000Z", 1800.01, second.id],
    ]);
    expect(await prisma.lesson.count({ where: { tutorId: tutor.id, isPaid: true } })).toBe(2);

    const stored = await Promise.all(
      rows.map(({ id }) => tutor.get(`/payment-receipts/${id}`).expect(200))
    );
    await tutor
      .post("/payment-receipts/merge")
      .send({
        requestId: randomUUID(),
        date: "2026-11-30",
        amountKopecks: 300001,
        sources: stored.map(({ body: item }) => ({
          kind: "receipt",
          id: item.id,
          revision: item.revision,
          amountKopecks: Math.round(item.receivedAmount * 100),
        })),
      })
      .expect(200);
    expect(await prisma.paymentReceipt.count({ where: { tutorId: tutor.id } })).toBe(1);
  });

  it("preserves stable detached allocations while splitting", async () => {
    const first = await makeLesson(tutor, "2026-11-30T10:00:00Z", {
      isPaid: true,
      receivedAmount: 1200,
    });
    const second = await makeLesson(tutor, "2026-12-03T10:00:00Z", {
      isPaid: true,
      receivedAmount: 1800,
    });
    const merged = await tutor
      .post("/payment-receipts/merge")
      .send({
        requestId: randomUUID(),
        date: "2026-11-30",
        amountKopecks: 300000,
        sources: [first, second].map((lesson) => ({
          kind: "single",
          id: lesson.id,
          revision: lesson.updatedAt.toISOString(),
          amountKopecks: Math.round(lesson.receivedAmount!.toNumber() * 100),
        })),
      })
      .expect(200);
    const receiptId = String(merged.body.receiptId);
    await tutor.delete(`/lessons/${second.id}`).send({}).expect(200);
    const receipt: IncomeHistoryReceiptDto = (
      await tutor.get(`/payment-receipts/${receiptId}`).expect(200)
    ).body;
    const detached = receipt.allocations.find((allocation) => allocation.lessonId === null)!;
    await tutor
      .post(`/payment-receipts/${receiptId}/split`)
      .send({
        requestId: randomUUID(),
        expectedRevision: receipt.revision,
        dates: receipt.allocations.map(({ allocationId }) => ({
          allocationId,
          date: "2026-12-01",
        })),
      })
      .expect(200);
    const preserved = await prisma.paymentAllocation.findUniqueOrThrow({
      where: { id: detached.allocationId },
    });
    expect(preserved).toMatchObject({ lessonId: null, startTime: second.startTime });
    expect(preserved.amount.toNumber()).toBe(1800);
  });
});
