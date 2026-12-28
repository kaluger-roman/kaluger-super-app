import { randomUUID } from "node:crypto";
import { prisma } from "../../../lib/prisma";
import { createCommand, createPaymentTutor, makeLesson, makeShare } from "./fixtures";
import type { PaymentTutor } from "./fixtures";
import { getReceipt, paid, refundPath, singleRefund, storedRefund } from "./refundFixtures";

const cancel = (revision: string, choice: "stay" | "transfer") => ({
  status: "CANCELLED",
  refundCancellation: { choice, expectedRevision: revision },
});

describe("lesson cancellation with refunds", () => {
  let tutor: PaymentTutor;
  beforeEach(async () => {
    tutor = await createPaymentTutor();
  });
  afterEach(async () => {
    await prisma.user.delete({ where: { id: tutor.id } });
  });
  const prepare = async (amount = 30000) => {
    const lesson = await makeLesson(tutor, "2090-11-25T10:00:00Z", {
      ...paid,
      status: "SCHEDULED",
    });
    const saved = await tutor.post(refundPath).send(singleRefund(lesson, amount)).expect(200);
    const path = `/lessons/${lesson.id}`;
    return {
      lesson,
      receipt: await getReceipt(tutor, saved.body.receiptId),
      path,
      preview: async () =>
        (await tutor.get(path + "/cancellation-info").expect(200)).body.cancellationInfo,
    };
  };

  it("should require an explicit choice and keep a partial amount with the cancelled lesson", async () => {
    const { path, preview, receipt } = await prepare();
    const candidate = await makeLesson(tutor, "2090-11-26T10:00:00Z", { status: "RESCHEDULED" });
    const info = await preview();
    expect(info).toMatchObject({
      kind: "refund",
      receivedAmount: 1000,
      refundedAmount: 300,
      remainingAmount: 700,
      nextLesson: {
        nextLessonId: candidate.id,
        nextLessonStartTime: candidate.startTime.toISOString(),
        nextLessonStudentName: "Ученик",
      },
    });
    await tutor.put(path).send({ status: "CANCELLED" }).expect(409);
    await tutor
      .put(path)
      .send({
        status: "CANCELLED",
        refundCancellation: { choice: "bad", expectedRevision: info.revision },
      })
      .expect(400);
    await tutor
      .put(path)
      .send({ ...cancel(info.revision, "stay"), status: "COMPLETED" })
      .expect(400);
    await tutor
      .put(path)
      .send({ ...cancel(info.revision, "stay"), notes: "Отменили" })
      .expect(200);
    await tutor.put(path).send({ status: "CANCELLED", notes: "Уточнение" }).expect(200);
    expect((await tutor.get(path)).body.lesson).toMatchObject({
      status: "CANCELLED",
      notes: "Уточнение",
      isPaid: true,
      refundedAmount: 300,
      paymentReceiptId: receipt.id,
    });
    expect((await tutor.get(`/lessons/${candidate.id}`)).body.lesson.isPaid).toBe(false);
  });

  it.each([30000, 100000])(
    "should only allow staying without a recipient for %i kopecks",
    async (amount) => {
      const { path, preview } = await prepare(amount);
      if (amount === 100000)
        await makeLesson(tutor, "2090-11-26T10:00:00Z", { status: "SCHEDULED" });
      const info = await preview();
      expect(info).toMatchObject({
        kind: "refund",
        remainingAmount: 1000 - amount / 100,
        nextLesson: null,
      });
      await tutor.put(path).send(cancel(info.revision, "transfer")).expect(409);
      await tutor.put(path).send(cancel(info.revision, "stay")).expect(200);
      expect((await tutor.get(path)).body.lesson).toMatchObject({
        status: "CANCELLED",
        isPaid: true,
        refundedAmount: amount / 100,
      });
    }
  );

  it("should reject changed amounts, candidate and removal of the last refund without applying edits", async () => {
    const { path, preview, receipt } = await prepare();
    const target = await makeLesson(tutor, "2090-11-26T10:00:00Z", { status: "SCHEDULED" });
    const old = await preview();
    await tutor
      .post(refundPath)
      .send(storedRefund(receipt, [20000]))
      .expect(200);
    await tutor
      .put(path)
      .send({ ...cancel(old.revision, "transfer"), notes: "Не записывать" })
      .expect(409);
    const changed = await preview();
    expect(changed.remainingAmount).toBe(500);
    await tutor.put(`/lessons/${target.id}`).send({ isPaid: true }).expect(200);
    await tutor.put(path).send(cancel(changed.revision, "transfer")).expect(409);
    const noTarget = await preview();
    expect(noTarget.nextLesson).toBeNull();
    for (let i = 0; i < 2; i++) {
      const current = await getReceipt(tutor, receipt.id);
      await tutor
        .post(`/payment-receipts/${receipt.id}/refunds/${current.refunds[0].id}/void`)
        .send({ confirmed: true, requestId: randomUUID(), expectedRevision: current.revision })
        .expect(200);
    }
    await tutor.put(path).send(cancel(noTarget.revision, "stay")).expect(409);
    expect((await tutor.get(path)).body.lesson).toMatchObject({
      status: "SCHEDULED",
      isPaid: true,
      notes: null,
    });
  });

  it("should reject a transfer combined with a shift of the recipient's recurring series", async () => {
    const lesson = await makeLesson(tutor, "2090-11-25T10:00:00Z", {
      ...paid,
      status: "SCHEDULED",
      isRecurring: true,
    });
    const target = await makeLesson(tutor, "2090-12-02T10:00:00Z", {
      status: "SCHEDULED",
      isRecurring: true,
    });
    const saved = await tutor.post(refundPath).send(singleRefund(lesson)).expect(200);
    const path = "/lessons/" + lesson.id;
    const info = (await tutor.get(path + "/cancellation-info").expect(200)).body.cancellationInfo;
    expect(info.nextLesson.nextLessonId).toBe(target.id);
    await tutor
      .put(path)
      .send({
        ...cancel(info.revision, "transfer"),
        startTime: "2020-11-25T10:00:00Z",
        endTime: "2020-11-25T11:00:00Z",
      })
      .expect(409);
    expect((await tutor.get(path)).body.lesson).toMatchObject({
      status: "SCHEDULED",
      isPaid: true,
      startTime: lesson.startTime.toISOString(),
    });
    expect((await tutor.get("/lessons/" + target.id)).body.lesson).toMatchObject({
      isPaid: false,
      startTime: target.startTime.toISOString(),
    });
    expect((await getReceipt(tutor, saved.body.receiptId)).allocations[0].lessonId).toBe(lesson.id);
    await tutor.put(path).send(cancel(info.revision, "transfer")).expect(200);
  });

  it("should serialize a concurrent transfer and refund against one snapshot", async () => {
    const { lesson, path, preview, receipt } = await prepare();
    const target = await makeLesson(tutor, "2090-11-26T10:00:00Z", { status: "SCHEDULED" });
    const info = await preview();
    const [move, refund] = await Promise.all([
      tutor.put(path).send(cancel(info.revision, "transfer")),
      tutor.post(refundPath).send({ ...storedRefund(receipt, [20000]), lessonId: lesson.id }),
    ]);
    expect([move.status, refund.status].sort()).toEqual([200, 409]);
    const moved = move.status === 200;
    expect((await getReceipt(tutor, receipt.id)).allocations).toMatchObject([
      {
        lessonId: moved ? target.id : lesson.id,
        refundedAmount: moved ? 300 : 500,
        receivedAmount: 1000,
      },
    ]);
    expect((await tutor.get(path).expect(200)).body.lesson).toMatchObject({
      status: moved ? "CANCELLED" : "SCHEDULED",
      isPaid: !moved,
    });
    expect((await tutor.get(`/lessons/${target.id}`).expect(200)).body.lesson.isPaid).toBe(moved);
  });

  it("should transfer the original allocation once, count it gross, and restore only the new lesson on void", async () => {
    const first = await makeLesson(tutor, "2090-11-25T10:00:00Z", { status: "SCHEDULED" });
    const second = await makeLesson(tutor, "2090-11-26T10:00:00Z", { status: "SCHEDULED" });
    const target = await makeLesson(tutor, "2090-11-27T10:00:00Z", { status: "RESCHEDULED" });
    const saved = await tutor
      .post("/payment-receipts")
      .send(
        createCommand(tutor, [makeShare(first, 100000), makeShare(second, 100000)], "2020-11-25")
      )
      .expect(200);
    const receipt = await getReceipt(tutor, saved.body.receiptId);
    const original = receipt.allocations.find((a) => a.lessonId === first.id)!;
    await tutor
      .post(refundPath)
      .send(
        storedRefund(
          receipt,
          receipt.allocations.map((a) => (a.lessonId === first.id ? 30000 : 0))
        )
      )
      .expect(200);
    const path = `/lessons/${first.id}`;
    const info = (await tutor.get(path + "/cancellation-info").expect(200)).body.cancellationInfo;
    expect(info.nextLesson.nextLessonId).toBe(target.id);
    const command = cancel(info.revision, "transfer");
    await tutor
      .put(path)
      .send({ ...command, price: 2000 })
      .expect(409);
    expect((await tutor.get(path)).body.lesson).toMatchObject({ price: 1000, isPaid: true });
    expect((await tutor.get("/lessons/" + target.id)).body.lesson.isPaid).toBe(false);
    const result = await tutor.put(path).send(command).expect(200);
    await tutor.get(path + "/cancellation-info").expect(409, { error: "Урок уже отменён" });
    expect(result.body.lesson).toMatchObject({
      status: "CANCELLED",
      isPaid: false,
      refundedAmount: 0,
      paymentReceiptId: null,
    });
    await tutor.put(path).send(command).expect(409);
    const current = await getReceipt(tutor, receipt.id);
    expect(current.allocations.find((a) => a.lessonId === target.id)).toMatchObject({
      allocationId: original.allocationId,
      receivedAmount: 1000,
      refundedAmount: 300,
    });
    expect(current.allocations.find((a) => a.lessonId === second.id)).toMatchObject({
      receivedAmount: 1000,
      refundedAmount: 0,
    });
    await tutor
      .post(refundPath)
      .send({ ...storedRefund(current, [100]), lessonId: first.id })
      .expect(409);
    const listed = await tutor
      .get("/lessons?paymentDateFrom=2020-11-25T00:00:00Z&paymentDateTo=2020-11-26T00:00:00Z")
      .expect(200);
    expect(listed.body.paymentsSummary).toEqual({ count: 2, sum: 2000 });
    expect(listed.body.lessons).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: target.id, refundedAmount: 300 })])
    );
    await tutor.delete(path).expect(200);
    const index = await getReceipt(tutor, receipt.id);
    const voided = await tutor
      .post(`/payment-receipts/${receipt.id}/refunds/${index.refunds[0].id}/void`)
      .send({ requestId: randomUUID(), confirmed: true, expectedRevision: index.revision })
      .expect(200);
    expect(voided.body.affectedLessonIds).toContain(target.id);
    expect(voided.body.affectedLessonIds).not.toContain(first.id);
    expect((await tutor.get(`/lessons/${target.id}`)).body.lesson).toMatchObject({
      isPaid: true,
      refundedAmount: 0,
      receivedAmount: 1000,
    });
    expect((await getReceipt(tutor, receipt.id)).refunds).toEqual([]);
  });
});
