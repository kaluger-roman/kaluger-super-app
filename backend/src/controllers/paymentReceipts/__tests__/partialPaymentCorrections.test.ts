import { randomUUID } from "node:crypto";
import { prisma } from "../../../lib/prisma";
import { createCommand, createPaymentTutor, makeLesson, makeShare } from "./fixtures";
import type { PaymentTutor } from "./fixtures";
import { getReceipt, refundPath, storedRefund } from "./refundFixtures";

describe("corrections and transfer of partial payments", () => {
  let tutor: PaymentTutor;

  beforeEach(async () => {
    tutor = await createPaymentTutor();
  });

  afterEach(async () => {
    await prisma.user.delete({ where: { id: tutor.id } });
  });

  it("corrects one independent receipt, rejects merging overlapping shares, and retains the other payment on a zero correction", async () => {
    const lesson = await makeLesson(tutor, "2026-11-25T10:00:00Z", {
      isPaid: true,
      receivedAmount: 700,
      isTaxExempt: true,
    });
    const saved = await tutor
      .post("/payment-receipts")
      .send({
        ...createCommand(tutor, [makeShare(lesson, 20000)], "2026-11-26"),
        standalone: true,
        allocations: [{ ...makeShare(lesson, 20000), isTaxExempt: false }],
      })
      .expect(200);
    const topup = await getReceipt(tutor, saved.body.receiptId);
    const recorded = await tutor.get(`/lessons/${lesson.id}`).expect(200);
    const old = await getReceipt(tutor, recorded.body.lesson.paymentAllocations[0].receiptId);

    await tutor
      .patch(`/payment-receipts/${topup.id}`)
      .send({
        requestId: randomUUID(),
        expectedRevision: topup.revision,
        date: "2026-11-27",
        amountKopecks: 30000,
        allocations: [
          {
            allocationId: topup.allocations[0].allocationId,
            amountKopecks: 30000,
            isTaxExempt: true,
          },
        ],
      })
      .expect(200);

    const full = await tutor.get(`/lessons/${lesson.id}`).expect(200);
    expect(full.body.lesson).toMatchObject({
      receivedAmount: 1000,
      paymentDate: "2026-11-27T00:00:00.000Z",
      paymentRemainderExpected: false,
      paymentAllocations: [
        {
          allocationId: old.allocations[0].allocationId,
          amount: 700,
          paymentDate: null,
          isTaxExempt: true,
        },
        {
          allocationId: topup.allocations[0].allocationId,
          amount: 300,
          isTaxExempt: true,
          taxIndependent: true,
        },
      ],
    });

    const currentTopup = await getReceipt(tutor, topup.id);
    const currentOld = await getReceipt(tutor, old.id);
    await tutor
      .post("/payment-receipts/merge")
      .send({
        requestId: randomUUID(),
        amountKopecks: 100000,
        date: currentTopup.date,
        sources: [currentOld, currentTopup].map((receipt) => ({
          kind: "receipt",
          id: receipt.id,
          revision: receipt.revision,
          amountKopecks: Math.round(receipt.receivedAmount * 100),
        })),
      })
      .expect(409, { error: "Нельзя объединить поступления с оплатой одного и того же урока" });
    expect(await prisma.paymentReceipt.count({ where: { tutorId: tutor.id } })).toBe(2);

    await tutor
      .patch(`/payment-receipts/${topup.id}`)
      .send({
        requestId: randomUUID(),
        expectedRevision: currentTopup.revision,
        date: currentTopup.date,
        amountKopecks: 0,
        allocations: [{ allocationId: topup.allocations[0].allocationId, amountKopecks: 0 }],
      })
      .expect(200);
    await tutor.get(`/payment-receipts/${topup.id}`).expect(404);
    const after = await tutor.get(`/lessons/${lesson.id}`).expect(200);
    expect(after.body.lesson).toMatchObject({
      isPaid: true,
      receivedAmount: 700,
      paymentDate: null,
      paymentReceiptId: old.id,
      paymentRemainderExpected: true,
      paymentAllocations: [{ receiptId: old.id, amount: 700, isTaxExempt: true }],
    });
    expect(await getReceipt(tutor, old.id)).toMatchObject({
      receivedAmount: 700,
      allocations: [{ allocationId: old.allocations[0].allocationId, hasPaymentDate: false }],
    });
  });

  it("adds a partial lesson in the receipt editor, prevents duplicates, and voids only the selected receipt", async () => {
    const partial = await makeLesson(tutor, "2026-11-25T10:00:00Z");
    const other = await makeLesson(tutor, "2026-11-26T10:00:00Z");
    const first = await tutor
      .post("/payment-receipts")
      .send(createCommand(tutor, [makeShare(partial, 20000)], "2026-11-25"))
      .expect(200);
    const second = await tutor
      .post("/payment-receipts")
      .send(createCommand(tutor, [makeShare(other, 100000)], "2026-11-26"))
      .expect(200);
    const receipt = await getReceipt(tutor, second.body.receiptId);
    const updatedPartial = await prisma.lesson.findUniqueOrThrow({ where: { id: partial.id } });
    const correction = {
      requestId: randomUUID(),
      expectedRevision: receipt.revision,
      amountKopecks: 130000,
      date: receipt.date,
      allocations: [
        { allocationId: receipt.allocations[0].allocationId, amountKopecks: 100000 },
        { ...makeShare(updatedPartial, 30000), isTaxExempt: true },
      ],
    };
    await tutor.patch(`/payment-receipts/${receipt.id}`).send(correction).expect(200);
    const current = await getReceipt(tutor, receipt.id);
    const lesson = await prisma.lesson.findUniqueOrThrow({ where: { id: partial.id } });
    expect(lesson.receivedAmount?.toNumber()).toBe(500);
    expect(lesson.paymentRemainderExpected).toBe(true);
    await tutor
      .patch(`/payment-receipts/${receipt.id}`)
      .send({
        requestId: randomUUID(),
        expectedRevision: current.revision,
        date: current.date,
        amountKopecks: 140000,
        allocations: [
          ...current.allocations.map(({ allocationId, receivedAmount }) => ({
            allocationId,
            amountKopecks: Math.round(receivedAmount * 100),
          })),
          makeShare(lesson, 10000),
        ],
      })
      .expect(409);
    await tutor
      .post(`/payment-receipts/${receipt.id}/void`)
      .send({
        requestId: randomUUID(),
        expectedRevision: current.revision,
        confirmedNoMoney: true,
      })
      .expect(200);
    const retained = await tutor.get(`/lessons/${partial.id}`).expect(200);
    expect(retained.body.lesson).toMatchObject({
      receivedAmount: 200,
      paymentDate: "2026-11-25T00:00:00.000Z",
      paymentAllocations: [{ receiptId: first.body.receiptId, amount: 200, taxIndependent: true }],
    });
    expect((await tutor.get(`/lessons/${other.id}`).expect(200)).body.lesson).toMatchObject({
      isPaid: false,
      receivedAmount: null,
      paymentAllocations: [],
    });
  });

  it("requires a fresh confirmation for transferring multiple receipts and preserves their dates", async () => {
    const source = await makeLesson(tutor, "2090-11-25T10:00:00Z", {
      status: "SCHEDULED",
      isPaid: true,
      receivedAmount: 200,
      paymentDate: new Date("2026-11-25T00:00:00Z"),
    });
    const target = await makeLesson(tutor, "2090-11-26T10:00:00Z", { status: "SCHEDULED" });
    const add = async (amount: number, date: string) => {
      const current = await prisma.lesson.findUniqueOrThrow({ where: { id: source.id } });
      await tutor
        .post("/payment-receipts")
        .send(createCommand(tutor, [makeShare(current, amount)], date))
        .expect(200);
    };
    await add(50000, "2026-11-26");
    const info = (await tutor.get(`/lessons/${source.id}/cancellation-info`).expect(200)).body
      .cancellationInfo;
    expect(info).toMatchObject({
      kind: "multiple",
      revision: expect.any(String),
      receivedAmount: 700,
      payments: [
        { amount: 200, date: "2026-11-25T00:00:00.000Z" },
        { amount: 500, date: "2026-11-26T00:00:00.000Z" },
      ],
      nextLesson: { nextLessonId: target.id },
    });
    await add(30000, "2026-11-27");
    const cancel = (expectedRevision: string) =>
      tutor.put(`/lessons/${source.id}`).send({
        status: "CANCELLED",
        refundCancellation: { choice: "transfer", expectedRevision },
      });
    await tutor.put(`/lessons/${source.id}`).send({ status: "CANCELLED" }).expect(409);
    await cancel(info.revision).expect(409);
    const latest = (await tutor.get(`/lessons/${source.id}/cancellation-info`).expect(200)).body
      .cancellationInfo;
    expect(latest).toMatchObject({
      receivedAmount: 1000,
      payments: [
        { receiptId: expect.any(String), amount: 200, date: "2026-11-25T00:00:00.000Z" },
        { receiptId: expect.any(String), amount: 500, date: "2026-11-26T00:00:00.000Z" },
        { receiptId: expect.any(String), amount: 300, date: "2026-11-27T00:00:00.000Z" },
      ],
    });
    await cancel(latest.revision).expect(200);
    expect((await tutor.get(`/lessons/${target.id}`).expect(200)).body.lesson).toMatchObject({
      receivedAmount: 1000,
      paymentAllocations: latest.payments.map(
        ({ receiptId, amount, date }: { receiptId: string; amount: number; date: string }) => ({
          receiptId,
          amount,
          paymentDate: date,
        })
      ),
    });
  });

  it("splits a receipt and transfers both payments and active refunds to the next unpaid lesson", async () => {
    const source = await makeLesson(tutor, "2090-11-25T10:00:00Z", { status: "SCHEDULED" });
    const other = await makeLesson(tutor, "2090-11-26T10:00:00Z", { status: "SCHEDULED" });
    const target = await makeLesson(tutor, "2090-11-27T10:00:00Z", {
      status: "SCHEDULED",
      isTaxExempt: false,
    });
    const group = await tutor
      .post("/payment-receipts")
      .send({
        ...createCommand(tutor, [makeShare(source, 20000), makeShare(other, 100000)], "2026-11-25"),
        allocations: [{ ...makeShare(source, 20000), isTaxExempt: true }, makeShare(other, 100000)],
      })
      .expect(200);
    const partial = await prisma.lesson.findUniqueOrThrow({ where: { id: source.id } });
    const topup = await tutor
      .post("/payment-receipts")
      .send({
        ...createCommand(tutor, [makeShare(partial, 80000)], "2026-11-26"),
        standalone: true,
      })
      .expect(200);

    const receipt = await getReceipt(tutor, group.body.receiptId);
    await tutor
      .post(`/payment-receipts/${receipt.id}/split`)
      .send({
        requestId: randomUUID(),
        expectedRevision: receipt.revision,
        dates: receipt.allocations.map(({ allocationId, lessonId }) => ({
          allocationId,
          date: lessonId === source.id ? "2026-11-27" : "2026-11-25",
        })),
      })
      .expect(200);
    const split = await tutor.get(`/lessons/${source.id}`).expect(200);
    expect(split.body.lesson).toMatchObject({
      receivedAmount: 1000,
      paymentDate: "2026-11-27T00:00:00.000Z",
      paymentAllocations: [
        { receiptId: topup.body.receiptId, amount: 800, isTaxExempt: false },
        { amount: 200, isTaxExempt: true, taxIndependent: true },
      ],
    });
    const originalShare = receipt.allocations.find(({ lessonId }) => lessonId === source.id)!;
    const splitShare = await prisma.paymentAllocation.findUniqueOrThrow({
      where: { id: originalShare.allocationId },
    });
    const splitReceipt = await getReceipt(tutor, splitShare.receiptId);
    await tutor
      .post(refundPath)
      .send({ ...storedRefund(splitReceipt, [5000]), date: "2026-11-28" })
      .expect(200);
    const info = (await tutor.get(`/lessons/${source.id}/cancellation-info`).expect(200)).body
      .cancellationInfo;
    expect(info).toMatchObject({
      kind: "refund",
      receivedAmount: 1000,
      refundedAmount: 50,
      payments: [
        { receiptId: topup.body.receiptId, amount: 800, date: "2026-11-26T00:00:00.000Z" },
        { receiptId: splitReceipt.id, amount: 200, date: "2026-11-27T00:00:00.000Z" },
      ],
      nextLesson: { nextLessonId: target.id },
    });
    await tutor
      .put(`/lessons/${source.id}`)
      .send({
        status: "CANCELLED",
        refundCancellation: { choice: "transfer", expectedRevision: info.revision },
      })
      .expect(200);
    const recipient = await tutor.get(`/lessons/${target.id}`).expect(200);
    expect(recipient.body.lesson).toMatchObject({
      receivedAmount: 1000,
      refundedAmount: 50,
      paymentRemainderExpected: false,
      paymentAllocations: [
        { receiptId: topup.body.receiptId, amount: 800, isTaxExempt: false, taxIndependent: true },
        {
          allocationId: originalShare.allocationId,
          amount: 200,
          refundedAmount: 50,
          isTaxExempt: true,
          taxIndependent: true,
        },
      ],
    });
    expect((await tutor.get(`/lessons/${source.id}`).expect(200)).body.lesson).toMatchObject({
      isPaid: false,
      paymentAllocations: [],
    });
    expect(await getReceipt(tutor, splitReceipt.id)).toMatchObject({
      refunds: [{ amount: 50 }],
      allocations: [
        { lessonId: target.id, allocationId: originalShare.allocationId, refundedAmount: 50 },
      ],
    });
    expect((await tutor.get(`/lessons/${other.id}`).expect(200)).body.lesson.receivedAmount).toBe(
      1000
    );
  });

  it("supports a prospect's two standalone payments and updates both receipt headers on student linkage", async () => {
    const prospect = await makeLesson(tutor, "2026-11-25T10:00:00Z", {
      studentId: null,
      prospectName: "Иван",
      isPaid: true,
      receivedAmount: 700,
    });
    const other = await makeLesson(tutor, "2026-11-26T10:00:00Z");
    const command = {
      ...createCommand(tutor, [makeShare(prospect, 30000)], "2026-11-26"),
      studentId: null,
      standalone: true,
    };
    await tutor
      .post("/payment-receipts")
      .send({
        ...command,
        amountKopecks: 40000,
        allocations: [makeShare(prospect, 30000), makeShare(other, 10000)],
      })
      .expect(400);
    await tutor
      .put(`/lessons/${prospect.id}`)
      .send({ prospectName: "Иван П.", paymentReceipt: command })
      .expect(200);
    const receipts = await prisma.paymentReceipt.findMany({ where: { tutorId: tutor.id } });
    expect(receipts).toHaveLength(2);
    expect(
      receipts.every(
        (receipt) =>
          receipt.studentId === null && receipt.prospectName === "Иван П." && receipt.isStandalone
      )
    ).toBe(true);
    const linked = await tutor
      .put(`/lessons/${prospect.id}`)
      .send({ studentId: tutor.studentId })
      .expect(200);
    expect(linked.body.lesson).toMatchObject({ receivedAmount: 1000, studentId: tutor.studentId });
    const after = await prisma.paymentReceipt.findMany({ where: { tutorId: tutor.id } });
    expect(
      after.every(
        (receipt) => receipt.studentId === tutor.studentId && receipt.prospectName === null
      )
    ).toBe(true);
  });

  it("serializes different top-up requests submitted with the same lesson revision", async () => {
    const lesson = await makeLesson(tutor, "2026-11-25T10:00:00Z");
    await tutor
      .post("/payment-receipts")
      .send(createCommand(tutor, [makeShare(lesson, 20000)], "2026-11-25"))
      .expect(200);
    const partial = await prisma.lesson.findUniqueOrThrow({ where: { id: lesson.id } });
    const topups = [
      createCommand(tutor, [makeShare(partial, 30000)], "2026-11-26"),
      createCommand(tutor, [makeShare(partial, 30000)], "2026-11-26"),
    ];
    const responses = await Promise.all(
      topups.map((command) => tutor.post("/payment-receipts").send(command))
    );
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const winner = responses.findIndex((response) => response.status === 200);
    await tutor.post("/payment-receipts").send(topups[winner]).expect(200, responses[winner].body);
    expect(await prisma.paymentReceipt.count({ where: { tutorId: tutor.id } })).toBe(2);
    expect(
      (
        await prisma.lesson.findUniqueOrThrow({ where: { id: lesson.id } })
      ).receivedAmount?.toNumber()
    ).toBe(500);
  });
});
