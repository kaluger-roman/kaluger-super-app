import { randomUUID } from "node:crypto";
import { prisma } from "../../../lib/prisma";
import { generateStudentToken } from "../../../utils/studentAuth";
import { createPaymentTutor, makeLesson } from "./fixtures";
import type { PaymentTutor } from "./fixtures";
import { getReceipt, paid, refundPath, singleRefund, storedRefund } from "./refundFixtures";

describe("refund conflicts", () => {
  let tutor: PaymentTutor;
  let other: PaymentTutor;
  beforeEach(async () => {
    [tutor, other] = await Promise.all([createPaymentTutor(), createPaymentTutor()]);
  });
  afterEach(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [tutor.id, other.id] } } });
  });

  it("should replay a confirmation after materializing a single payment and serialize different requests", async () => {
    const lesson = await makeLesson(tutor, "2020-11-25T10:00:00Z", paid);
    const first = singleRefund(lesson);
    const [one, two] = await Promise.all([
      tutor.post(refundPath).send(first).expect(200),
      tutor.post(refundPath).send(first).expect(200),
    ]);
    expect(one.body).toEqual(two.body);
    const id = String(one.body.receiptId);
    const receipt = await getReceipt(tutor, id);
    expect(receipt.refunds).toHaveLength(1);
    await tutor
      .post(refundPath)
      .send({ ...first, date: "2020-12-04" })
      .expect(409);
    await tutor
      .post(refundPath)
      .send({ ...first, requestId: randomUUID() })
      .expect(409);
    const results = await Promise.all([
      tutor.post(refundPath).send(storedRefund(receipt, [50000])),
      tutor.post(refundPath).send({ ...storedRefund(receipt, [50000]), lessonId: lesson.id }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    await tutor.post(refundPath).send(first).expect(200, one.body);
    const updated = await getReceipt(tutor, id);
    expect(updated.allocations[0].refundedAmount).toBe(800);
    expect(updated.refunds).toHaveLength(2);
    await tutor
      .post(refundPath)
      .send(storedRefund(updated, [20001]))
      .expect(409);
    expect(await prisma.paymentOperation.count({ where: { tutorId: tutor.id } })).toBe(2);
  });

  it("should allow two separate identical transfers on the same day only with fresh confirmation", async () => {
    const lesson = await makeLesson(tutor, "2020-11-25T10:00:00Z", paid);
    const saved = await tutor.post(refundPath).send(singleRefund(lesson)).expect(200);
    const receipt = await getReceipt(tutor, saved.body.receiptId);
    const second = storedRefund(receipt, [30000]);
    await tutor.post(refundPath).send(second).expect(200);
    await tutor
      .post(refundPath)
      .send({ ...second, requestId: randomUUID() })
      .expect(409);
    const latest = await getReceipt(tutor, receipt.id);
    expect(latest.refunds.map((r) => [r.amount, r.date])).toEqual([
      [300, "2020-12-05"],
      [300, "2020-12-05"],
    ]);
  });

  it("should prevent access by another tutor and a student and reject foreign allocations even at zero", async () => {
    const lesson = await makeLesson(tutor, "2020-11-25T10:00:00Z", paid);
    const command = singleRefund(lesson);
    const token = generateStudentToken({
      studentUserId: "student",
      email: "student@example.invalid",
      isStudent: true,
      tokenVersion: 0,
    });
    await tutor.post(refundPath).set("Authorization", `Bearer ${token}`).send(command).expect(401);
    await other.post(refundPath).send(command).expect(404);
    const saved = await tutor.post(refundPath).send(command).expect(200);
    const receipt = await getReceipt(tutor, saved.body.receiptId);
    const next = storedRefund(receipt, [1]);
    await other.post(refundPath).send(next).expect(404);
    const second = await makeLesson(other, "2020-11-26T10:00:00Z", paid);
    const foreign = await other.post(refundPath).send(singleRefund(second)).expect(200);
    const otherReceipt = await getReceipt(other, foreign.body.receiptId);
    await tutor
      .post(refundPath)
      .send({
        ...next,
        allocations: [
          ...next.allocations,
          { allocationId: otherReceipt.allocations[0].allocationId, amountKopecks: 0 },
        ],
      })
      .expect(409);
    expect((await getReceipt(tutor, receipt.id)).refunds).toHaveLength(1);
  });

  it("should reject the previous lesson after an automatic transfer", async () => {
    const lesson = await makeLesson(tutor, "2090-11-25T10:00:00Z", {
      ...paid,
      status: "SCHEDULED",
    });
    const target = await makeLesson(tutor, "2090-11-26T10:00:00Z", { status: "SCHEDULED" });
    const command = singleRefund(lesson);
    await tutor.put(`/lessons/${lesson.id}`).send({ status: "CANCELLED" }).expect(200);
    await tutor.post(refundPath).send(command).expect(409);
    const recipient = await prisma.lesson.findUniqueOrThrow({ where: { id: target.id } });
    expect(recipient.isPaid).toBe(true);
    await tutor.post(refundPath).send(singleRefund(recipient)).expect(200);
  });
});
