import request from "supertest";
import { app } from "../../../index";
import { prisma } from "../../../lib/prisma";
import { createCommand, createPaymentTutor, makeLesson, makeShare } from "./fixtures";
import type { PaymentTutor } from "./fixtures";

describe("payment receipt registration", () => {
  let tutor: PaymentTutor;
  let otherTutor: PaymentTutor;

  beforeEach(async () => {
    [tutor, otherTutor] = await Promise.all([createPaymentTutor(), createPaymentTutor()]);
  });

  afterEach(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [tutor.id, otherTutor.id] } } });
  });

  it("writes exact amounts and replays overlapping confirmations and a later retry", async () => {
    const first = await makeLesson(tutor, "2026-12-01T10:00:00Z");
    const second = await makeLesson(tutor, "2026-12-03T10:00:00Z");
    const command = createCommand(tutor, [makeShare(first, 120000), makeShare(second, 180001)]);
    const [saved, retried] = await Promise.all([
      tutor.post("/payment-receipts").send(command).expect(200),
      tutor.post("/payment-receipts").send(command).expect(200),
    ]);
    expect(saved.body).toEqual({
      receiptId: expect.any(String),
      affectedLessonIds: [first.id, second.id],
    });
    expect(retried.body).toEqual(saved.body);
    expect(await prisma.paymentReceipt.count({ where: { tutorId: tutor.id } })).toBe(1);

    const receipt = await tutor.get(`/payment-receipts/${saved.body.receiptId}`).expect(200);
    expect(receipt.body).toMatchObject({
      date: command.date,
      receivedAmount: 3000.01,
      allocations: expect.arrayContaining([
        expect.objectContaining({ lessonId: first.id, receivedAmount: 1200 }),
        expect.objectContaining({ lessonId: second.id, receivedAmount: 1800.01 }),
      ]),
    });
    const lessons = await prisma.lesson.findMany({
      where: { tutorId: tutor.id },
      orderBy: { startTime: "asc" },
    });
    expect(lessons.map(({ receivedAmount }) => receivedAmount?.toFixed(2))).toEqual([
      "1200.00",
      "1800.01",
    ]);
    expect(lessons.every(({ isPaid }) => isPaid)).toBe(true);
    await tutor
      .post("/payment-receipts")
      .send({ ...command, date: "2026-11-29" })
      .expect(409);
    await tutor.post("/payment-receipts").send(command).expect(200, saved.body);
  });

  it("rejects foreign, stale, and one-kopeck mismatch without changing either lesson", async () => {
    const first = await makeLesson(tutor, "2026-12-01T10:00:00Z");
    const second = await makeLesson(tutor, "2026-12-03T10:00:00Z");
    const foreign = await makeLesson(otherTutor, "2026-12-03T11:00:00Z");
    const command = createCommand(tutor, [makeShare(first, 120000), makeShare(second, 180001)]);
    await request(app).post("/api/payment-receipts").send(command).expect(401);
    await tutor
      .post("/payment-receipts")
      .send({ ...command, amountKopecks: 300000 })
      .expect(400);
    await tutor
      .post("/payment-receipts")
      .send(createCommand(tutor, [makeShare(first, 120000), makeShare(foreign, 180001)]))
      .expect(404);
    await prisma.lesson.update({
      where: { id: second.id },
      data: { price: 1400, updatedAt: new Date(second.updatedAt.getTime() + 1000) },
    });
    await tutor.post("/payment-receipts").send(command).expect(409);
    expect(await prisma.paymentReceipt.count({ where: { tutorId: tutor.id } })).toBe(0);
    expect(
      await prisma.lesson.count({
        where: { id: { in: [first.id, second.id, foreign.id] }, isPaid: true },
      })
    ).toBe(0);
  });

  it("rejects invalid instants and oversized commands at the API boundary", async () => {
    const lesson = await makeLesson(tutor, "2026-12-01T10:00:00Z");
    const command = createCommand(tutor, [makeShare(lesson, 120000)]);

    await tutor
      .post("/payment-receipts")
      .send({ ...command, requestId: "r".repeat(129) })
      .expect(400);
    await tutor
      .post("/payment-receipts")
      .send({ ...command, allocations: Array(501).fill(null) })
      .expect(400, { error: "В одном поступлении можно распределить до 500 уроков" });
    for (const invalidInstant of ["2026-12-01T10:00:00", "2026-12-01T24:00:00Z"]) {
      await tutor
        .post("/payment-receipts")
        .send({
          ...command,
          allocations: [{ ...command.allocations[0], expectedUpdatedAt: invalidInstant }],
        })
        .expect(400);
      await tutor
        .get("/payment-receipts/lessons")
        .query({ studentId: tutor.studentId, mode: "before", reference: invalidInstant })
        .expect(400);
    }
    expect(await prisma.paymentReceipt.count({ where: { tutorId: tutor.id } })).toBe(0);
  });

  it("lists 10 nearby lessons at a time with stable duplicate times and jumps to a future month", async () => {
    const reference = "2026-12-01T12:00:00Z";
    const anchor = await makeLesson(tutor, reference);
    const earlier = await Promise.all(
      Array.from({ length: 12 }, () => makeLesson(tutor, "2026-11-30T12:00:00Z"))
    );
    const upcoming = await makeLesson(tutor, "2027-02-01T00:00:00Z", { status: "SCHEDULED" });
    await makeLesson(tutor, "2026-11-30T10:00:00Z", { status: "CANCELLED" });
    const zero = await makeLesson(tutor, "2026-11-30T10:00:00Z", {
      isPaid: true,
      receivedAmount: 0,
    });
    await makeLesson(tutor, "2026-11-30T10:00:00Z", { price: 0 });
    const query = {
      studentId: tutor.studentId,
      reference,
      anchorLessonId: anchor.id,
      mode: "before",
    };
    const first = await tutor.get("/payment-receipts/lessons").query(query).expect(200);
    expect(first.body.lessons).toHaveLength(10);
    expect(first.body.lessons[0].price).toBe(1000);
    expect(first.body.total).toBe(13);
    expect(first.body.nextCursor).toEqual(expect.any(String));

    const second = await tutor
      .get("/payment-receipts/lessons")
      .query({ ...query, cursor: first.body.nextCursor })
      .expect(200);
    expect(second.body).toMatchObject({ nextCursor: null, total: 13 });
    expect(second.body.lessons).toHaveLength(3);
    expect(second.body.lessons[2]).toMatchObject({
      id: zero.id,
      receivedAmount: 0,
      refundedAmount: 0,
      remainingAmount: 1000,
    });
    const orderedIds = earlier
      .map(({ id }) => id)
      .sort()
      .reverse();
    expect([...first.body.lessons, ...second.body.lessons].map(({ id }) => id)).toEqual([
      ...orderedIds,
      zero.id,
    ]);
    const month = await tutor
      .get("/payment-receipts/lessons")
      .query({ ...query, mode: "month", month: "2027-02" })
      .expect(200);
    expect(month.body).toMatchObject({
      total: 1,
      nextCursor: null,
      lessons: [{ id: upcoming.id }],
    });
    await otherTutor.get("/payment-receipts/lessons").query(query).expect(404);
  });

  it("applies the lesson edit together with payment and keeps the original edit when receipt validation fails", async () => {
    const anchor = await makeLesson(tutor, "2026-12-01T10:00:00Z");
    const other = await makeLesson(tutor, "2026-12-02T10:00:00Z");
    const draft = createCommand(tutor, [makeShare(anchor, 100000), makeShare(other, 100000)]);
    const updatedOther = await prisma.lesson.update({
      where: { id: other.id },
      data: { price: 1400, updatedAt: new Date(other.updatedAt.getTime() + 1000) },
    });
    const stale = await tutor
      .put(`/lessons/${anchor.id}`)
      .send({ notes: "Обновление", paymentReceipt: draft })
      .expect(409);
    expect(stale.body.code).toBe("PAYMENT_RECEIPT_CONFLICT");
    expect(await prisma.lesson.findUnique({ where: { id: anchor.id } })).toMatchObject({
      notes: null,
      isPaid: false,
    });

    const final = createCommand(tutor, [
      makeShare(anchor, 100000),
      makeShare(updatedOther, 100000),
    ]);
    await tutor
      .put(`/lessons/${anchor.id}`)
      .send({ notes: "Нужно откатить", price: 0, paymentReceipt: final })
      .expect(409);
    const unchanged = await prisma.lesson.findUniqueOrThrow({ where: { id: anchor.id } });
    expect(unchanged.notes).toBeNull();
    expect(unchanged.price?.toNumber()).toBe(anchor.price?.toNumber());
    expect(unchanged.isPaid).toBe(false);
    expect(await prisma.paymentReceipt.count({ where: { tutorId: tutor.id } })).toBe(0);

    const response = await tutor
      .put(`/lessons/${anchor.id}`)
      .send({ notes: "Обновление", paymentReceipt: final })
      .expect(200);
    expect(response.body.lesson).toMatchObject({
      notes: "Обновление",
      isPaid: true,
      paymentReceiptId: response.body.paymentReceipt.receiptId,
    });
    const replay = await tutor
      .put(`/lessons/${anchor.id}`)
      .send({ notes: "Обновление", paymentReceipt: final })
      .expect(200);
    expect(replay.body.paymentReceipt).toEqual(response.body.paymentReceipt);
    expect(await prisma.paymentReceipt.count({ where: { tutorId: tutor.id } })).toBe(1);
  });
  it("uses the current owned student at the end of the atomic edit", async () => {
    const nextStudent = await prisma.student.create({
      data: { tutorId: tutor.id, name: "Другой ученик" },
    });
    const anchor = await makeLesson(tutor, "2026-12-01T10:00:00Z");
    const other = await makeLesson(tutor, "2026-12-02T10:00:00Z", { studentId: nextStudent.id });
    const command = createCommand(tutor, [makeShare(anchor, 100000), makeShare(other, 100000)]);
    const response = await tutor
      .put(`/lessons/${anchor.id}`)
      .send({
        studentId: nextStudent.id,
        paymentReceipt: { ...command, studentId: nextStudent.id },
      })
      .expect(200);
    expect(response.body.lesson).toMatchObject({
      studentId: nextStudent.id,
      isPaid: true,
      paymentReceiptId: response.body.paymentReceipt.receiptId,
    });
  });
});
