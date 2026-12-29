import { randomUUID } from "node:crypto";
import { prisma } from "../../../lib/prisma";
import { createCommand, createPaymentTutor, makeLesson, makeShare } from "./fixtures";
import type { PaymentTutor } from "./fixtures";
import { getReceipt, refundPath, storedRefund } from "./refundFixtures";

describe("partial lesson payments", () => {
  let tutor: PaymentTutor;

  beforeEach(async () => {
    tutor = await createPaymentTutor();
  });

  afterEach(async () => {
    await prisma.user.delete({ where: { id: tutor.id } });
  });

  const registerGroup = async () => {
    const first = await makeLesson(tutor, "2026-11-25T10:00:00Z");
    const second = await makeLesson(tutor, "2026-11-26T10:00:00Z");
    const third = await makeLesson(tutor, "2026-11-27T10:00:00Z");
    const result = await tutor
      .post("/payment-receipts")
      .send(
        createCommand(
          tutor,
          [makeShare(first, 100000), makeShare(second, 100000), makeShare(third, 20000)].map(
            (share) => ({ ...share, isTaxExempt: true })
          ),
          "2026-11-27"
        )
      )
      .expect(200);
    return { first, second, third, receiptId: String(result.body.receiptId) };
  };

  it("rejects a second initial payment recorded against the old lesson version", async () => {
    const lesson = await makeLesson(tutor, "2026-11-25T10:00:00Z");
    const version = lesson.updatedAt.toISOString();
    await tutor
      .put(`/lessons/${lesson.id}`)
      .send({ isPaid: true, receivedAmount: 200, expectedPaymentUpdatedAt: version })
      .expect(200);
    await tutor
      .put(`/lessons/${lesson.id}`)
      .send({ isPaid: true, receivedAmount: 800, expectedPaymentUpdatedAt: version })
      .expect(409);
    const saved = await prisma.lesson.findUniqueOrThrow({ where: { id: lesson.id } });
    expect(saved.receivedAmount?.toNumber()).toBe(200);
    await tutor
      .post("/payment-receipts")
      .send(createCommand(tutor, [makeShare(saved, 80000)], "2026-11-26"))
      .expect(200);
    expect((await tutor.get(`/lessons/${lesson.id}`).expect(200)).body.lesson).toMatchObject({
      receivedAmount: 1000,
      paymentAllocations: [{ amount: 200 }, { amount: 800 }],
    });
  });

  it("rejects a stale closure or removal after correcting the received amount", async () => {
    const lesson = await makeLesson(tutor, "2026-11-25T10:00:00Z");
    const first = await tutor
      .put(`/lessons/${lesson.id}`)
      .send({ isPaid: true, receivedAmount: 700 })
      .expect(200);
    const oldVersion = first.body.lesson.updatedAt;
    const corrected = await tutor
      .put(`/lessons/${lesson.id}`)
      .send({ isPaid: true, receivedAmount: 200, expectedPaymentUpdatedAt: oldVersion })
      .expect(200);
    await tutor
      .put(`/lessons/${lesson.id}`)
      .send({ paymentRemainderExpected: false, expectedPaymentUpdatedAt: oldVersion })
      .expect(409);
    await tutor
      .put(`/lessons/${lesson.id}`)
      .send({ isPaid: false, expectedPaymentUpdatedAt: oldVersion })
      .expect(409);
    expect((await tutor.get(`/lessons/${lesson.id}`).expect(200)).body.lesson).toMatchObject({
      receivedAmount: 200,
      isPaid: true,
      paymentRemainderExpected: true,
    });
    const closed = await tutor
      .put(`/lessons/${lesson.id}`)
      .send({
        paymentRemainderExpected: false,
        expectedPaymentUpdatedAt: corrected.body.lesson.updatedAt,
      })
      .expect(200);
    expect(closed.body.lesson).toMatchObject({
      receivedAmount: 200,
      paymentRemainderExpected: false,
    });
  });

  it("returns the version of the shifted recurring lesson that can be used for a top-up", async () => {
    const source = await makeLesson(tutor, "2090-11-25T10:00:00Z", {
      status: "SCHEDULED",
      isRecurring: true,
    });
    await makeLesson(tutor, "2090-12-02T10:00:00Z", { status: "SCHEDULED", isRecurring: true });
    await tutor
      .post("/payment-receipts")
      .send(createCommand(tutor, [makeShare(source, 20000)], "2026-11-25"))
      .expect(200);
    const shifted = await tutor
      .put(`/lessons/${source.id}`)
      .send({ startTime: "2090-11-25T12:00:00Z", endTime: "2090-11-25T13:00:00Z" })
      .expect(200);
    const current = await prisma.lesson.findUniqueOrThrow({ where: { id: source.id } });
    expect(shifted.body.lesson.updatedAt).toBe(current.updatedAt.toISOString());
    await tutor
      .post("/payment-receipts")
      .send(
        createCommand(
          tutor,
          [{ ...makeShare(current, 80000), expectedUpdatedAt: shifted.body.lesson.updatedAt }],
          "2026-11-26"
        )
      )
      .expect(200);
  });

  it("includes the underpaid group lesson in onlyUnpaid before pagination and removes it when the price is reduced", async () => {
    const { third } = await registerGroup();
    const earlier = await makeLesson(tutor, "2026-11-24T10:00:00Z");
    const query = { onlyUnpaid: "true", status: "COMPLETED", limit: 1 };

    const firstPage = await tutor.get("/lessons").query(query).expect(200);
    expect(firstPage.body.lessons.map(({ id }: { id: string }) => id)).toEqual([third.id]);
    expect(firstPage.body.pagination).toMatchObject({ total: 2, totalPages: 2 });
    expect(firstPage.body.lessons[0]).toMatchObject({ paymentRemainderExpected: true });

    const secondPage = await tutor
      .get("/lessons")
      .query({ ...query, page: 2 })
      .expect(200);
    expect(secondPage.body.lessons.map(({ id }: { id: string }) => id)).toEqual([earlier.id]);

    const reduced = await tutor.put(`/lessons/${third.id}`).send({ price: 200 }).expect(200);
    expect(reduced.body.lesson).toMatchObject({ paymentRemainderExpected: false });
    const after = await tutor.get("/lessons").query(query).expect(200);
    expect(after.body.lessons.map(({ id }: { id: string }) => id)).toEqual([earlier.id]);
    expect(after.body.pagination.total).toBe(1);
  });

  it("records the 800-ruble top-up after a 2200-ruble group receipt with separate dates and tax flags", async () => {
    const { third, receiptId } = await registerGroup();
    const partial = await prisma.lesson.findUniqueOrThrow({ where: { id: third.id } });
    const candidates = await tutor
      .get("/payment-receipts/lessons")
      .query({
        studentId: tutor.studentId,
        mode: "month",
        month: "2026-11",
        reference: "2026-11-27T00:00:00Z",
      })
      .expect(200);
    expect(candidates.body).toMatchObject({
      total: 1,
      lessons: [
        {
          id: third.id,
          receivedAmount: 200,
          refundedAmount: 0,
          remainingAmount: 800,
          isTaxExempt: false,
        },
      ],
    });
    const topup = await tutor
      .post("/payment-receipts")
      .send({
        ...createCommand(tutor, [makeShare(partial, 80000)], "2026-11-29"),
        standalone: true,
        allocations: [{ ...makeShare(partial, 80000), isTaxExempt: false }],
      })
      .expect(200);

    const lesson = await tutor.get(`/lessons/${third.id}`).expect(200);
    expect(Number(lesson.body.lesson.receivedAmount)).toBe(1000);
    expect(lesson.body.lesson).toMatchObject({
      isPaid: true,
      paymentReceiptId: null,
      paymentRemainderExpected: false,
      paymentDate: "2026-11-29T00:00:00.000Z",
      refundedAmount: 0,
      paymentAllocations: expect.arrayContaining([
        expect.objectContaining({
          receiptId,
          amount: 200,
          paymentDate: "2026-11-27T00:00:00.000Z",
          isTaxExempt: true,
          taxIndependent: true,
        }),
        expect.objectContaining({
          receiptId: topup.body.receiptId,
          amount: 800,
          paymentDate: "2026-11-29T00:00:00.000Z",
          isTaxExempt: false,
          taxIndependent: true,
          isStandalone: true,
        }),
      ]),
    });
    expect(lesson.body.lesson.paymentAllocations).toHaveLength(2);
    for (const [from, to, sum, count] of [
      ["2026-11-27T00:00:00Z", "2026-11-28T00:00:00Z", 2200, 3],
      ["2026-11-29T00:00:00Z", "2026-11-30T00:00:00Z", 800, 1],
      ["2026-11-27T00:00:00Z", "2026-11-30T00:00:00Z", 3000, 3],
    ] as const) {
      const selected = await tutor
        .get("/lessons")
        .query({ paymentDateFrom: from, paymentDateTo: to, limit: 1 })
        .expect(200);
      expect(selected.body.lessons[0].id).toBe(third.id);
      expect(selected.body.paymentsSummary).toEqual({ sum, count });
      expect(selected.body.pagination.total).toBe(count);
    }
  });

  it("uses the numerical remainder including zero and kopecks, and combines it with upcoming status", async () => {
    const unpaid = await makeLesson(tutor, "2090-11-25T10:00:00Z", { status: "SCHEDULED" });
    const zero = await makeLesson(tutor, "2090-11-26T10:00:00Z", {
      status: "RESCHEDULED",
      isPaid: true,
      receivedAmount: 0,
    });
    const kopeck = await makeLesson(tutor, "2090-11-27T10:00:00Z", {
      status: "SCHEDULED",
      isPaid: true,
      receivedAmount: 999.99,
    });
    const active = await makeLesson(tutor, "2090-11-28T10:00:00Z", { status: "IN_PROGRESS" });
    await makeLesson(tutor, "2090-11-29T10:00:00Z", { status: "SCHEDULED", isPaid: true });
    await makeLesson(tutor, "2090-11-30T10:00:00Z", {
      status: "SCHEDULED",
      isPaid: true,
      receivedAmount: 1000.01,
    });
    await makeLesson(tutor, "2090-12-01T10:00:00Z", { status: "SCHEDULED", price: null });
    await makeLesson(tutor, "2090-12-02T10:00:00Z", { status: "SCHEDULED", price: 0 });
    await makeLesson(tutor, "2089-12-02T10:00:00Z", { status: "SCHEDULED" });
    await makeLesson(tutor, "2090-12-03T10:00:00Z", { status: "CANCELLED" });
    await makeLesson(tutor, "2090-12-04T10:00:00Z");

    const result = await tutor
      .get("/lessons")
      .query({
        onlyUnpaid: "true",
        upcoming: "true",
        currentTime: "2090-11-25T00:00:00Z",
        noPagination: "true",
      })
      .expect(200);
    expect(result.body.lessons.map(({ id }: { id: string }) => id)).toEqual([
      unpaid.id,
      zero.id,
      kopeck.id,
      active.id,
    ]);
  });

  it("excludes a removed legacy payment from the payment date range", async () => {
    const lesson = await makeLesson(tutor, "2026-11-25T10:00:00Z", {
      isPaid: true,
      receivedAmount: 700,
      paymentDate: new Date("2026-11-25T10:00:00Z"),
    });
    await tutor.put(`/lessons/${lesson.id}`).send({ isPaid: false }).expect(200);
    const result = await tutor
      .get("/lessons")
      .query({
        paymentDateFrom: "2026-11-25T00:00:00Z",
        paymentDateTo: "2026-11-25T23:59:59Z",
      })
      .expect(200);
    expect(result.body.lessons).toEqual([]);
    expect(result.body.pagination.total).toBe(0);
  });

  it("rounds the received amount in the same way as the stored lesson price", async () => {
    const lesson = await makeLesson(tutor, "2026-11-25T10:00:00Z");
    const result = await tutor
      .put(`/lessons/${lesson.id}`)
      .send({ price: 1.005, isPaid: true })
      .expect(200);
    expect(result.body.lesson).toMatchObject({
      price: 1.01,
      receivedAmount: 1.01,
      paymentRemainderExpected: false,
    });
  });

  it("keeps the lesson revision increasing when a status write started before a payment update", async () => {
    const lesson = await makeLesson(tutor, "2090-11-25T10:00:00Z", { status: "SCHEDULED" });
    await tutor
      .post("/payment-receipts")
      .send(createCommand(tutor, [makeShare(lesson, 20000)], "2026-11-25"))
      .expect(200);
    const paid = await prisma.lesson.findUniqueOrThrow({ where: { id: lesson.id } });
    await prisma.lesson.updateMany({
      where: { id: lesson.id },
      data: { status: "IN_PROGRESS", updatedAt: lesson.updatedAt },
    });
    const started = await prisma.lesson.findUniqueOrThrow({ where: { id: lesson.id } });
    expect(started.status).toBe("IN_PROGRESS");
    expect(started.updatedAt.getTime()).toBeGreaterThan(paid.updatedAt.getTime());
  });

  it("tracks an optional expected remainder independently from the numerical filter", async () => {
    const lesson = await makeLesson(tutor, "2026-11-25T10:00:00Z");
    const payment = await tutor
      .put(`/lessons/${lesson.id}`)
      .send({ isPaid: true, receivedAmount: 700 })
      .expect(200);
    expect(payment.body.lesson.paymentRemainderExpected).toBe(true);
    await tutor.put(`/lessons/${lesson.id}`).send({ paymentRemainderExpected: "true" }).expect(400);
    const closed = await tutor
      .put(`/lessons/${lesson.id}`)
      .send({ paymentRemainderExpected: false })
      .expect(200);
    expect(closed.body.lesson.paymentRemainderExpected).toBe(false);
    const selected = await tutor.get("/lessons?onlyUnpaid=true").expect(200);
    expect(selected.body.lessons).toMatchObject([{ id: lesson.id }]);
    const reopened = await tutor
      .put(`/lessons/${lesson.id}`)
      .send({ paymentRemainderExpected: true })
      .expect(200);
    expect(reopened.body.lesson.paymentRemainderExpected).toBe(true);
    const lowered = await tutor.put(`/lessons/${lesson.id}`).send({ price: 700 }).expect(200);
    expect(lowered.body.lesson.paymentRemainderExpected).toBe(false);

    const historical = await makeLesson(tutor, "2026-11-26T10:00:00Z", {
      isPaid: true,
      receivedAmount: 700,
    });
    const unchanged = await tutor
      .put(`/lessons/${historical.id}`)
      .send({ notes: "Старый окончательный расчёт" })
      .expect(200);
    expect(unchanged.body.lesson.paymentRemainderExpected).toBe(false);
  });

  it("clears the expected remainder when a recurring price change is propagated to a paid future lesson", async () => {
    const base = await makeLesson(tutor, "2090-11-25T10:00:00Z", {
      status: "SCHEDULED",
      isRecurring: true,
    });
    const future = await makeLesson(tutor, "2090-12-02T10:00:00Z", {
      status: "SCHEDULED",
      isRecurring: true,
    });
    await tutor
      .post("/payment-receipts")
      .send(createCommand(tutor, [makeShare(future, 70000)], "2026-11-29"))
      .expect(200);
    expect(
      (await prisma.lesson.findUniqueOrThrow({ where: { id: future.id } })).paymentRemainderExpected
    ).toBe(true);
    await tutor.put(`/lessons/${base.id}`).send({ price: 700 }).expect(200);
    expect((await tutor.get(`/lessons/${future.id}`).expect(200)).body.lesson).toMatchObject({
      price: 700,
      receivedAmount: 700,
      paymentRemainderExpected: false,
    });
  });

  it("materializes an inferred legacy payment before an atomic top-up and preserves its tax flag", async () => {
    const legacy = await makeLesson(tutor, "2026-11-25T10:00:00Z", {
      isPaid: true,
      receivedAmount: 700,
      isTaxExempt: true,
    });
    const command = {
      ...createCommand(tutor, [makeShare(legacy, 30000)], "2026-11-29"),
      standalone: true,
    };
    const result = await tutor
      .put(`/lessons/${legacy.id}`)
      .send({ isTaxExempt: false, paymentReceipt: command })
      .expect(200);
    const { lesson, paymentReceipt } = result.body;
    expect(lesson).toMatchObject({
      receivedAmount: 1000,
      paymentDate: "2026-11-29T00:00:00.000Z",
      isTaxExempt: false,
      paymentAllocations: [
        {
          amount: 700,
          paymentDate: null,
          isTaxExempt: true,
          taxIndependent: true,
          isStandalone: true,
        },
        {
          amount: 300,
          paymentDate: "2026-11-29T00:00:00.000Z",
          isTaxExempt: false,
          taxIndependent: true,
          isStandalone: true,
        },
      ],
    });
    const oldShare = lesson.paymentAllocations[0];
    const old = await getReceipt(tutor, oldShare.receiptId);
    expect(old).toMatchObject({
      receivedAmount: 700,
      allocations: [{ hasPaymentDate: false, isTaxExempt: true }],
    });
    await tutor.put(`/lessons/${legacy.id}`).send({ isTaxExempt: true }).expect(200);
    expect(await getReceipt(tutor, paymentReceipt.receiptId)).toMatchObject({
      allocations: [{ isTaxExempt: false, taxIndependent: true }],
    });
  });

  it("uses the selected receipt for refunds, rejects stale top-ups, and restores the filter after excluding a refund", async () => {
    const { third, receiptId } = await registerGroup();
    const partial = await prisma.lesson.findUniqueOrThrow({ where: { id: third.id } });
    const command = {
      ...createCommand(tutor, [makeShare(partial, 80000)], "2026-11-29"),
      standalone: true,
    };
    const saved = await tutor.post("/payment-receipts").send(command).expect(200);
    await tutor.post("/payment-receipts").send(command).expect(200, saved.body);
    const fullyPaid = await prisma.lesson.findUniqueOrThrow({ where: { id: third.id } });
    const first = await getReceipt(tutor, receiptId);
    const refund = {
      ...storedRefund(
        first,
        first.allocations.map(({ lessonId }) => (lessonId === third.id ? 1 : 0))
      ),
      date: "2026-11-30",
    };
    await tutor.post(refundPath).send(refund).expect(200);
    const after = await tutor.get(`/lessons/${third.id}`).expect(200);
    expect(after.body.lesson).toMatchObject({
      receivedAmount: 1000,
      refundedAmount: 0.01,
      paymentRemainderExpected: false,
    });
    expect(new Date(after.body.lesson.updatedAt).getTime()).toBeGreaterThan(
      fullyPaid.updatedAt.getTime()
    );
    const filtered = await tutor.get("/lessons?onlyUnpaid=true").expect(200);
    expect(filtered.body.lessons).toMatchObject([{ id: third.id }]);
    await tutor
      .post("/payment-receipts")
      .send(createCommand(tutor, [makeShare(fullyPaid, 1)], "2026-11-30"))
      .expect(409);
    const receipt = await getReceipt(tutor, receiptId);
    expect(receipt.allocations.find(({ lessonId }) => lessonId === third.id)).toMatchObject({
      refundedAmount: 0.01,
    });
    expect(await getReceipt(tutor, saved.body.receiptId)).toMatchObject({
      allocations: [{ refundedAmount: 0 }],
    });
    await tutor
      .post(`/payment-receipts/${receiptId}/refunds/${receipt.refunds[0].id}/void`)
      .send({
        requestId: randomUUID(),
        expectedRevision: receipt.revision,
        confirmed: true,
      })
      .expect(200);
    const restored = await tutor.get("/lessons?onlyUnpaid=true").expect(200);
    expect(restored.body.lessons).toEqual([]);
  });
});
