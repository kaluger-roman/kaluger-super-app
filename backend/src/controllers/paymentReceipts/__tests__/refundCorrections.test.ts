import { randomUUID } from "node:crypto";
import { prisma } from "../../../lib/prisma";
import { createCommand, createPaymentTutor, makeLesson, makeShare } from "./fixtures";
import type { PaymentTutor } from "./fixtures";
import { getReceipt, paid, refundPath, singleRefund, storedRefund } from "./refundFixtures";

describe("payment refund corrections", () => {
  let tutor: PaymentTutor;
  let other: PaymentTutor;
  beforeEach(async () => {
    [tutor, other] = await Promise.all([createPaymentTutor(), createPaymentTutor()]);
  });
  afterEach(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [tutor.id, other.id] } } });
  });

  it("should void only the confirmed refund and replay without invalidating the other payment or refunds", async () => {
    const lesson = await makeLesson(tutor, "2020-11-25T10:00:00Z", paid);
    const first = await tutor.post(refundPath).send(singleRefund(lesson)).expect(200);
    const receipt = await getReceipt(tutor, first.body.receiptId);
    const next = storedRefund(receipt, [20000]);
    await tutor.post(refundPath).send(next).expect(200);
    const before = await getReceipt(tutor, receipt.id);
    const beforeLesson = (await tutor.get("/lessons/" + lesson.id).expect(200)).body.lesson;
    expect(beforeLesson).toMatchObject({
      refundRevision: 2,
      refundedAmount: 500,
    });
    expect(new Date(beforeLesson.updatedAt).getTime()).toBeGreaterThan(lesson.updatedAt.getTime());
    const refund = before.refunds.find((item) => item.amount === 200)!;
    const uri = `/payment-receipts/${receipt.id}/refunds/${refund.id}/void`;
    const confirmation = {
      confirmed: true,
      requestId: randomUUID(),
      expectedRevision: before.revision,
    };
    await tutor
      .post(uri)
      .send({ ...confirmation, confirmed: false })
      .expect(400);
    await other.post(uri).send(confirmation).expect(404);
    await tutor.post(uri.replace(refund.id, "unknown")).send(confirmation).expect(404);
    await tutor
      .post(uri)
      .send({ ...confirmation, expectedRevision: receipt.revision })
      .expect(409);
    const response = await tutor.post(uri).send(confirmation).expect(200);
    const afterVoid = await getReceipt(tutor, receipt.id);
    const afterVoidLesson = (await tutor.get("/lessons/" + lesson.id).expect(200)).body.lesson;
    await tutor.post(uri).send(confirmation).expect(200, response.body);
    await tutor.post(refundPath).send(next).expect(200);
    const after = await getReceipt(tutor, receipt.id);
    expect(after.refunds).toEqual(receipt.refunds);
    expect(after.receivedAmount).toBe(1000);
    expect(after.allocations[0].refundedAmount).toBe(300);
    const afterLesson = (await tutor.get("/lessons/" + lesson.id).expect(200)).body.lesson;
    expect(afterLesson).toMatchObject({
      refundRevision: 3,
      refundedAmount: 300,
    });
    expect(new Date(afterLesson.updatedAt).getTime()).toBeGreaterThan(
      new Date(beforeLesson.updatedAt).getTime()
    );
    expect(after.revision).not.toBe(receipt.revision);
    expect(after.revision).not.toBe(before.revision);
    expect(after.revision).toBe(afterVoid.revision);
    expect(afterLesson.updatedAt).toBe(afterVoidLesson.updatedAt);
    await tutor
      .post(uri)
      .send({ ...confirmation, expectedRevision: after.revision, requestId: randomUUID() })
      .expect(409);
    expect(await prisma.lesson.findUnique({ where: { id: lesson.id } })).toEqual({
      ...lesson,
      updatedAt: new Date(afterLesson.updatedAt),
    });
  });

  it("should protect refunded shares and dates while allowing redistribution and splitting after void", async () => {
    const first = await makeLesson(tutor, "2020-11-26T10:00:00Z");
    const second = await makeLesson(tutor, "2020-11-27T10:00:00Z");
    const saved = await tutor
      .post("/payment-receipts")
      .send(
        createCommand(tutor, [makeShare(first, 100000), makeShare(second, 100000)], "2020-11-25")
      )
      .expect(200);
    const initial = await getReceipt(tutor, saved.body.receiptId);
    await tutor
      .post(refundPath)
      .send(storedRefund(initial, [40000, 0]))
      .expect(200);
    const receipt = await getReceipt(tutor, initial.id);
    const base = `/payment-receipts/${initial.id}`;
    const [a, b] = receipt.allocations;
    const edit = (amount: number, date = "2020-11-25") => ({
      requestId: randomUUID(),
      expectedRevision: receipt.revision,
      date,
      amountKopecks: 180000,
      allocations: [
        ...(amount === 0 ? [] : [{ allocationId: a.allocationId, amountKopecks: amount }]),
        { allocationId: b.allocationId, amountKopecks: 180000 - amount },
      ],
    });
    const dates = receipt.allocations.map((item) => ({
      allocationId: item.allocationId,
      date: "2020-11-25",
    }));
    await tutor
      .post(base + "/split")
      .send({ requestId: randomUUID(), expectedRevision: receipt.revision, dates })
      .expect(409);
    await tutor
      .post(base + "/void")
      .send({ requestId: randomUUID(), expectedRevision: receipt.revision, confirmedNoMoney: true })
      .expect(409);
    await tutor.put(`/lessons/${a.lessonId}`).send({ isPaid: false }).expect(409);
    await tutor.patch(base).send(edit(0)).expect(409);
    await tutor.patch(base).send(edit(35000)).expect(409);
    await tutor.patch(base).send(edit(90000, "2020-12-06")).expect(409);
    await tutor.patch(base).send(edit(90000, "2020-12-05")).expect(200);
    const after = await getReceipt(tutor, receipt.id);
    expect(after.refunds).toEqual(receipt.refunds);
    expect(after.allocations.find((item) => item.allocationId === a.allocationId)).toMatchObject({
      receivedAmount: 900,
      refundedAmount: 400,
    });
    await tutor
      .post(`${base}/refunds/${after.refunds[0].id}/void`)
      .send({ requestId: randomUUID(), expectedRevision: after.revision, confirmed: true })
      .expect(200);
    const released = await getReceipt(tutor, receipt.id);
    await tutor
      .post(base + "/split")
      .send({ requestId: randomUUID(), expectedRevision: released.revision, dates })
      .expect(200);
  });

  it("should project the chosen payment date to both live lessons after void, merge and split", async () => {
    const first = await makeLesson(tutor, "2020-11-25T10:00:00Z", { ...paid, paymentDate: null });
    const second = await makeLesson(tutor, "2020-11-26T10:00:00Z", paid);
    const saved = await tutor.post(refundPath).send(singleRefund(first)).expect(200);
    const initial = await getReceipt(tutor, saved.body.receiptId);
    await tutor
      .post(`/payment-receipts/${initial.id}/refunds/${initial.refunds[0].id}/void`)
      .send({
        requestId: randomUUID(),
        confirmed: true,
        expectedRevision: initial.revision,
      })
      .expect(200);
    const current = await getReceipt(tutor, initial.id);
    expect((await tutor.get(`/lessons/${first.id}`)).body.lesson.paymentDate).toBeNull();
    const merged = await tutor
      .post("/payment-receipts/merge")
      .send({
        requestId: randomUUID(),
        date: current.date,
        amountKopecks: 200000,
        sources: [
          { kind: "receipt", id: current.id, revision: current.revision, amountKopecks: 100000 },
          {
            kind: "single",
            id: second.id,
            revision: second.updatedAt.toISOString(),
            amountKopecks: 100000,
          },
        ],
      })
      .expect(200);
    const grouped = await getReceipt(tutor, merged.body.receiptId);
    expect(grouped.allocations.find((item) => item.lessonId === first.id)).toMatchObject({
      hasPaymentDate: true,
    });
    const filter =
      "/lessons?paymentDateFrom=2020-11-25T00:00:00Z&paymentDateTo=2020-11-26T00:00:00Z";
    expect((await tutor.get(filter).expect(200)).body.paymentsSummary).toEqual({
      count: 2,
      sum: 2000,
    });
    await tutor
      .post(`/payment-receipts/${grouped.id}/split`)
      .send({
        requestId: randomUUID(),
        expectedRevision: grouped.revision,
        dates: grouped.allocations.map(({ allocationId }) => ({
          allocationId,
          date: current.date,
        })),
      })
      .expect(200);
    expect((await tutor.get(filter).expect(200)).body.paymentsSummary).toEqual({
      count: 2,
      sum: 2000,
    });
  });

  it("should allow a student correction only after the standalone refund has been voided", async () => {
    const lesson = await makeLesson(tutor, "2090-11-25T10:00:00Z", {
      ...paid,
      status: "SCHEDULED",
    });
    const newStudent = await prisma.student.create({
      data: { tutorId: tutor.id, name: "Другой ученик" },
    });
    const recorded = await tutor.post(refundPath).send(singleRefund(lesson)).expect(200);
    const receipt = await getReceipt(tutor, recorded.body.receiptId);
    const path = "/lessons/" + lesson.id;
    await tutor.put(path).send({ studentId: newStudent.id }).expect(409);
    expect((await getReceipt(tutor, receipt.id)).studentId).toBe(tutor.studentId);
    await tutor
      .post(`/payment-receipts/${receipt.id}/refunds/${receipt.refunds[0].id}/void`)
      .send({ requestId: randomUUID(), confirmed: true, expectedRevision: receipt.revision })
      .expect(200);
    await tutor.put(path).send({ studentId: other.studentId }).expect(404);
    const changed = await tutor.put(path).send({ studentId: newStudent.id }).expect(200);
    expect(changed.body.lesson).toMatchObject({
      studentId: newStudent.id,
      isPaid: true,
      receivedAmount: 1000,
      refundedAmount: 0,
      paymentReceiptId: receipt.id,
      paymentReceiptStandalone: true,
    });
    expect(await getReceipt(tutor, receipt.id)).toMatchObject({
      studentId: newStudent.id,
      receivedAmount: 1000,
      refunds: [],
    });
  });

  it("should keep an edited payment on or before every refund when report timezones change", async () => {
    const lesson = await makeLesson(tutor, "2025-11-25T10:00:00Z", {
      ...paid,
      paymentDate: new Date("2025-11-25T13:00:00Z"),
    });
    const recorded = await tutor
      .post(refundPath)
      .set("X-Timezone", "Pacific/Honolulu")
      .send({ ...singleRefund(lesson), date: "2025-11-30" })
      .expect(200);
    const base = `/payment-receipts/${recorded.body.receiptId}`;
    const receipt = (await tutor.get(base).set("X-Timezone", "Pacific/Kiritimati").expect(200))
      .body;
    expect(receipt.refunds[0].date).toBe("2025-12-01");
    await tutor
      .patch(base)
      .set("X-Timezone", "Pacific/Kiritimati")
      .send({
        requestId: randomUUID(),
        expectedRevision: receipt.revision,
        date: "2025-12-01",
        amountKopecks: 100000,
        allocations: [{ allocationId: receipt.allocations[0].allocationId, amountKopecks: 100000 }],
      })
      .expect(200);

    const stored = await prisma.paymentReceipt.findUniqueOrThrow({
      where: { id: receipt.id },
      include: { refunds: true },
    });
    expect(stored.refunds[0].refundedAt.toISOString()).toBe("2025-11-30T10:00:00.000Z");
    expect(stored.receivedAt.getTime()).toBe(stored.refunds[0].refundedAt.getTime());
    expect(
      (await tutor.get(base).set("X-Timezone", "Pacific/Kiritimati").expect(200)).body
    ).toMatchObject({ date: "2025-12-01", refunds: [{ date: "2025-12-01", amount: 300 }] });
    expect((await tutor.get(base).set("X-Timezone", "UTC").expect(200)).body).toMatchObject({
      date: "2025-11-30",
      refunds: [{ date: "2025-11-30", amount: 300 }],
    });
    expect((await tutor.get(`/lessons/${lesson.id}`).expect(200)).body.lesson.paymentDate).toBe(
      stored.receivedAt.toISOString()
    );
  });

  it("should preserve the chronology of a same-day refund after changing the report timezone", async () => {
    const lesson = await makeLesson(tutor, "2025-11-30T23:30:00Z", { ...paid, paymentDate: null });
    const recorded = await tutor
      .post(refundPath)
      .set("X-Timezone", "UTC")
      .send({ ...singleRefund(lesson), date: "2025-11-30" })
      .expect(200);
    const receipt = await getReceipt(tutor, recorded.body.receiptId);
    expect(receipt.date).toBe("2025-12-01");
    expect(receipt.refunds[0].date).toBe(receipt.date);
    await tutor
      .patch("/payment-receipts/" + receipt.id)
      .send({
        requestId: randomUUID(),
        expectedRevision: receipt.revision,
        date: receipt.date,
        amountKopecks: 90000,
        allocations: [{ allocationId: receipt.allocations[0].allocationId, amountKopecks: 90000 }],
      })
      .expect(200);
    expect(await getReceipt(tutor, receipt.id)).toMatchObject({
      receivedAmount: 900,
      refunds: [{ amount: 300, date: receipt.date }],
    });
  });

  it("should explicitly confirm an inferred payment day without changing its original instant or active refunds", async () => {
    const lesson = await makeLesson(tutor, "2020-11-25T10:00:00Z", { ...paid, paymentDate: null });
    const recorded = await tutor.post(refundPath).send(singleRefund(lesson)).expect(200);
    const before = await getReceipt(tutor, recorded.body.receiptId);
    expect(before.allocations[0].hasPaymentDate).toBe(false);
    const correction = {
      requestId: randomUUID(),
      expectedRevision: before.revision,
      date: before.date,
      confirmDate: true,
      amountKopecks: 100000,
      allocations: [{ allocationId: before.allocations[0].allocationId, amountKopecks: 100000 }],
    };
    await tutor
      .patch(`/payment-receipts/${before.id}`)
      .send({ ...correction, confirmDate: "true" })
      .expect(400);
    await tutor.patch(`/payment-receipts/${before.id}`).send(correction).expect(200);
    const confirmed = await getReceipt(tutor, before.id);
    expect(confirmed.allocations[0].hasPaymentDate).toBe(true);
    expect(confirmed.refunds).toEqual(before.refunds);
    expect(confirmed.date).toBe(before.date);
    expect((await tutor.get(`/lessons/${lesson.id}`).expect(200)).body.lesson).toMatchObject({
      paymentDate: lesson.startTime.toISOString(),
      receivedAmount: 1000,
      refundedAmount: 300,
    });
    const selected = await tutor
      .get("/lessons?paymentDateFrom=2020-11-25T00:00:00Z&paymentDateTo=2020-11-26T00:00:00Z")
      .expect(200);
    expect(selected.body.paymentsSummary).toEqual({ count: 1, sum: 1000 });
  });

  it("should restore the paid zero-amount correction after the last standalone refund is excluded", async () => {
    const lesson = await makeLesson(tutor, "2020-11-25T10:00:00Z", paid);
    const recorded = await tutor.post(refundPath).send(singleRefund(lesson)).expect(200);
    const before = await getReceipt(tutor, recorded.body.receiptId);
    const base = `/payment-receipts/${before.id}`;
    const allocationId = before.allocations[0].allocationId;
    await tutor
      .post(`${base}/refunds/${before.refunds[0].id}/void`)
      .send({ requestId: randomUUID(), confirmed: true, expectedRevision: before.revision })
      .expect(200);
    const released = await getReceipt(tutor, before.id);
    const correction = {
      requestId: randomUUID(),
      expectedRevision: released.revision,
      date: released.date,
      amountKopecks: 0,
      allocations: [{ allocationId, amountKopecks: 0 }],
    };
    const saved = await tutor.patch(base).send(correction).expect(200);
    await tutor.patch(base).send(correction).expect(200, saved.body);
    expect(saved.body.affectedLessonIds).toEqual([lesson.id]);
    expect(await prisma.paymentReceipt.findUnique({ where: { id: before.id } })).toBeNull();
    expect((await tutor.get(`/lessons/${lesson.id}`).expect(200)).body.lesson).toMatchObject({
      isPaid: true,
      receivedAmount: 0,
      paymentDate: paid.paymentDate.toISOString(),
      paymentReceiptId: null,
      refundedAmount: 0,
    });
    const selected = await tutor
      .get("/lessons?paymentDateFrom=2020-11-25T00:00:00Z&paymentDateTo=2020-11-26T00:00:00Z")
      .expect(200);
    expect(selected.body.paymentsSummary).toEqual({ count: 0, sum: 0 });
  });

  it("should reject zero corrections for active refunds and grouped receipts", async () => {
    const lesson = await makeLesson(tutor, "2020-11-25T10:00:00Z", paid);
    const recorded = await tutor.post(refundPath).send(singleRefund(lesson)).expect(200);
    const active = await getReceipt(tutor, recorded.body.receiptId);
    const zero = (receipt: typeof active) => ({
      requestId: randomUUID(),
      expectedRevision: receipt.revision,
      date: receipt.date,
      amountKopecks: 0,
      allocations: receipt.allocations.map(({ allocationId }) => ({
        allocationId,
        amountKopecks: 0,
      })),
    });
    await tutor.patch(`/payment-receipts/${active.id}`).send(zero(active)).expect(409);
    expect(await getReceipt(tutor, active.id)).toMatchObject({
      receivedAmount: 1000,
      refunds: active.refunds,
    });

    const first = await makeLesson(tutor, "2020-11-26T10:00:00Z");
    const second = await makeLesson(tutor, "2020-11-27T10:00:00Z");
    const group = await tutor
      .post("/payment-receipts")
      .send(
        createCommand(tutor, [makeShare(first, 100000), makeShare(second, 100000)], "2020-11-25")
      )
      .expect(200);
    const grouped = await getReceipt(tutor, group.body.receiptId);
    await tutor.patch(`/payment-receipts/${grouped.id}`).send(zero(grouped)).expect(400);
    expect(await getReceipt(tutor, grouped.id)).toMatchObject({
      receivedAmount: 2000,
      refunds: [],
    });
  });

  it("should block merging and payment removal until void, preserve a missing date on amount-only edits", async () => {
    const first = await makeLesson(tutor, "2020-11-25T10:00:00Z", { ...paid, paymentDate: null });
    const second = await makeLesson(tutor, "2020-11-26T10:00:00Z", paid);
    const saved = await tutor.post(refundPath).send(singleRefund(first)).expect(200);
    const receipt = await getReceipt(tutor, saved.body.receiptId);
    const base = `/payment-receipts/${receipt.id}`;
    const merge = {
      requestId: randomUUID(),
      date: receipt.date,
      amountKopecks: 200000,
      sources: [
        { kind: "receipt", id: receipt.id, revision: receipt.revision, amountKopecks: 100000 },
        {
          kind: "single",
          id: second.id,
          revision: second.updatedAt.toISOString(),
          amountKopecks: 100000,
        },
      ],
    };
    await tutor.post("/payment-receipts/merge").send(merge).expect(409);
    await tutor
      .patch(base)
      .send({
        requestId: randomUUID(),
        date: receipt.date,
        expectedRevision: receipt.revision,
        amountKopecks: 90000,
        allocations: [{ allocationId: receipt.allocations[0].allocationId, amountKopecks: 90000 }],
      })
      .expect(200);
    const updated = await getReceipt(tutor, receipt.id);
    expect(updated.allocations[0]).toMatchObject({
      hasPaymentDate: false,
      receivedAmount: 900,
      refundedAmount: 300,
    });
    expect((await tutor.get(`/lessons/${first.id}`)).body.lesson.paymentDate).toBeNull();
    await tutor
      .post(`${base}/refunds/${updated.refunds[0].id}/void`)
      .send({ requestId: randomUUID(), expectedRevision: updated.revision, confirmed: true })
      .expect(200);
    const current = await getReceipt(tutor, receipt.id);
    await tutor
      .post(base + "/void")
      .send({ requestId: randomUUID(), expectedRevision: current.revision, confirmedNoMoney: true })
      .expect(200);
    expect((await tutor.get(`/lessons/${first.id}`)).body.lesson.isPaid).toBe(false);
  });
});
