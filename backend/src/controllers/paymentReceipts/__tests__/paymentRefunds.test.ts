import { prisma } from "../../../lib/prisma";
import type { TaxRulePreview } from "../../../types";
import { createCommand, createPaymentTutor, makeLesson, makeShare } from "./fixtures";
import type { PaymentTutor } from "./fixtures";
import { getReceipt, paid, refundPath, singleRefund, storedRefund } from "./refundFixtures";

describe("POST /api/payment-receipts/refunds", () => {
  let tutor: PaymentTutor;
  beforeEach(async () => {
    tutor = await createPaymentTutor();
  });
  afterEach(async () => {
    await prisma.user.delete({ where: { id: tutor.id } });
  });

  it("should reject a refund for a legacy paid lesson with no recorded received amount", async () => {
    const lesson = await makeLesson(tutor, "2020-11-25T10:00:00Z", {
      ...paid,
      receivedAmount: null,
    });

    await tutor.post(refundPath).send(singleRefund(lesson, 1)).expect(409);
    expect(await prisma.paymentReceipt.count({ where: { tutorId: tutor.id } })).toBe(0);
    expect(await prisma.paymentOperation.count({ where: { tutorId: tutor.id } })).toBe(0);
    expect(await prisma.lesson.findUnique({ where: { id: lesson.id } })).toEqual(lesson);
  });

  it("should preserve the original gross payment, lesson and inferred day for a paid trial", async () => {
    const lesson = await makeLesson(tutor, "2020-11-29T22:17:00Z", {
      ...paid,
      paymentDate: null,
      studentId: null,
      prospectName: "Иван",
      price: 0,
    });
    await tutor
      .post(refundPath)
      .send({ ...singleRefund(lesson), date: "2020-11-29" })
      .expect(400);
    const saved = await tutor
      .post(refundPath)
      .send({ ...singleRefund(lesson, 1), date: "2020-11-30" })
      .expect(200);
    expect(saved.body.affectedLessonIds).toEqual([lesson.id]);
    const updatedLesson = await prisma.lesson.findUniqueOrThrow({ where: { id: lesson.id } });
    expect(updatedLesson.updatedAt.getTime()).toBeGreaterThan(lesson.updatedAt.getTime());
    expect(updatedLesson).toEqual({ ...lesson, updatedAt: updatedLesson.updatedAt });
    const receipt = await prisma.paymentReceipt.findUniqueOrThrow({
      where: { id: saved.body.receiptId },
      include: { allocations: true, refunds: true },
    });
    expect(receipt).toMatchObject({
      isStandalone: true,
      refundRevision: 1,
      receivedAt: lesson.startTime,
      prospectName: "Иван",
      studentId: null,
      allocations: [
        { lessonId: lesson.id, sourcePaymentDate: lesson.startTime, hasPaymentDate: false },
      ],
    });
    expect(receipt.amount.toString()).toBe("1000");
    expect(receipt.refunds[0].amount.toString()).toBe("0.01");
    const result = await tutor.get(`/lessons/${lesson.id}`).expect(200);
    expect(result.body.lesson).toMatchObject({
      refundedAmount: 0.01,
      refundRevision: 1,
      paymentReceiptId: receipt.id,
      isPaid: true,
      paymentDate: null,
    });
    const moved = await tutor
      .put(`/lessons/${lesson.id}`)
      .send({ startTime: "2020-12-01T10:00:00Z", endTime: "2020-12-01T11:00:00Z" })
      .expect(200);
    expect(moved.body.lesson).toMatchObject({ refundedAmount: 0.01, paymentDate: null });
    expect((await getReceipt(tutor, receipt.id)).date).toBe("2020-11-30");
  });

  it("should keep refunds when a trial name is corrected and the student is linked", async () => {
    const lesson = await makeLesson(tutor, "2090-11-25T10:00:00Z", {
      ...paid,
      status: "SCHEDULED",
      studentId: null,
      prospectName: "Ваня",
    });
    const path = "/lessons/" + lesson.id;
    const saved = await tutor.post(refundPath).send(singleRefund(lesson)).expect(200);
    const before = await getReceipt(tutor, saved.body.receiptId);
    await tutor.put(path).send({ prospectName: " Иван " }).expect(200);
    const renamed = await getReceipt(tutor, before.id);
    expect(renamed.studentName).toBe("Иван");
    expect(renamed.revision).not.toBe(before.revision);
    const other = await createPaymentTutor();
    try {
      await tutor.put(path).send({ studentId: other.studentId }).expect(404);
      expect((await getReceipt(tutor, before.id)).studentId).toBeNull();
      await tutor.put(path).send({ studentId: tutor.studentId }).expect(200);
      const linked = await getReceipt(tutor, before.id);
      expect(linked).toMatchObject({
        studentId: tutor.studentId,
        studentName: "Ученик",
        refunds: before.refunds,
        allocations: [{ allocationId: before.allocations[0].allocationId, refundedAmount: 300 }],
      });
      expect((await tutor.get(path)).body.lesson).toMatchObject({
        studentId: tutor.studentId,
        prospectName: null,
        paymentReceiptId: before.id,
        refundedAmount: 300,
      });
      await tutor.put(path).send({ studentId: other.studentId }).expect(409);
    } finally {
      await prisma.user.delete({ where: { id: other.id } });
    }
  });

  it("should distinguish a refunded individual payment from a shared receipt in the tax rule preview", async () => {
    const standalone = await makeLesson(tutor, "2020-11-25T10:00:00Z", paid);
    const first = await makeLesson(tutor, "2020-12-01T10:00:00Z");
    const second = await makeLesson(tutor, "2020-12-02T10:00:00Z");
    const path = `/students/${tutor.studentId}/tax-rule`;
    const initial: TaxRulePreview = (await tutor.get(`${path}/preview`).expect(200)).body;
    expect(initial.lessons.find(({ id }) => id === standalone.id)?.payment).toMatchObject({
      kind: "single",
      receivedAmount: 1000,
    });

    const refund = await tutor.post(refundPath).send(singleRefund(standalone)).expect(200);
    const group = await tutor
      .post("/payment-receipts")
      .send(
        createCommand(tutor, [makeShare(first, 120000), makeShare(second, 80000)], "2020-11-25")
      )
      .expect(200);
    const preview: TaxRulePreview = (await tutor.get(`${path}/preview`).expect(200)).body;
    expect(preview.lessons.find(({ id }) => id === standalone.id)?.payment).toMatchObject({
      kind: "receipt",
      receiptId: refund.body.receiptId,
      isStandalone: true,
      receivedAmount: 1000,
    });
    for (const [lesson, amount] of [
      [first, 1200],
      [second, 800],
    ] as const) {
      expect(preview.lessons.find(({ id }) => id === lesson.id)?.payment).toMatchObject({
        kind: "receipt",
        receiptId: group.body.receiptId,
        isStandalone: false,
        receivedAmount: amount,
      });
    }

    const response = await tutor
      .put(path)
      .send({
        taxRule: "withoutTax",
        expectedRuleRevision: preview.taxRuleRevision,
        includePaid: true,
        resetExceptions: true,
        lessons: preview.lessons.map(({ id, revision }) => ({ id, revision })),
        expectedChangedLessonCount: 3,
        expectedAffectedPaymentCount: 2,
      })
      .expect(200);
    expect(response.body.affectedPaymentCount).toBe(2);
    expect(response.body.changedLessonIds).toHaveLength(3);
  });

  it("should keep a commission credit on the inferred payment date when the lesson moves", async () => {
    await prisma.student.update({
      where: { id: tutor.studentId },
      data: { commissionAmount: 1500 },
    });
    const lesson = await makeLesson(tutor, "2020-11-25T10:00:00Z", { ...paid, paymentDate: null });
    await tutor.post(refundPath).send(singleRefund(lesson)).expect(200);
    await tutor
      .put("/lessons/" + lesson.id)
      .send({ startTime: "2020-12-01T10:00:00Z", endTime: "2020-12-01T11:00:00Z" })
      .expect(200);
    for (const [month, amount] of [
      ["11", 1000],
      ["12", 0],
    ] as const) {
      const query = {
        startDate: "2020-" + month + "-01T00:00:00Z",
        endDate: "2020-" + month + "-28T23:59:59Z",
      };
      const summary = await tutor.get("/statistics").query(query).expect(200);
      const history = await tutor.get("/statistics/income-history").query(query).expect(200);
      expect(summary.body.commissionWrittenOffSum).toBe(amount);
      expect(history.body.summary.commissionTotal).toBe(amount);
    }
  });

  it("should refund a shared receipt in parts, preserve detached allocations and validate zero shares", async () => {
    const first = await makeLesson(tutor, "2020-12-01T10:00:00Z");
    const second = await makeLesson(tutor, "2020-12-02T10:00:00Z");
    const saved = await tutor
      .post("/payment-receipts")
      .send(
        createCommand(tutor, [makeShare(first, 120000), makeShare(second, 80000)], "2020-11-25")
      )
      .expect(200);
    const id = String(saved.body.receiptId);
    await tutor.delete(`/lessons/${second.id}`).expect(200);
    const receipt = await getReceipt(tutor, id);
    const pay = (a: number, b: number) =>
      storedRefund(
        receipt,
        receipt.allocations.map((item) => (item.lessonId === first.id ? a : b))
      );
    await tutor.post(refundPath).send(pay(29999, 80001)).expect(409);
    const mixed = { ...pay(30000, 80000), lessonId: first.id };
    await tutor
      .post(refundPath)
      .send(mixed)
      .expect(200, { receiptId: id, affectedLessonIds: [first.id] });
    const next = await getReceipt(tutor, id);
    expect(next.revision).not.toBe(receipt.revision);
    expect(next.refunds).toMatchObject([{ amount: 1100, date: "2020-12-05" }]);
    expect(next.refunds[0].allocations).toHaveLength(2);
    expect((await tutor.get("/lessons?weekly=true").expect(200)).body.lessons).toMatchObject([
      { id: first.id, refundedAmount: 300 },
    ]);
    await tutor.delete(`/students/${tutor.studentId}`).expect(200);
    const detached = await getReceipt(tutor, id);
    const full = storedRefund(
      detached,
      detached.allocations.map((a) =>
        a.lessonStartTime === first.startTime.toISOString() ? 90000 : 0
      )
    );
    await tutor.post(refundPath).send(full).expect(200, { receiptId: id, affectedLessonIds: [] });
    const after = await getReceipt(tutor, id);
    expect(after.allocations.map((a) => a.refundedAmount).sort((a, b) => a - b)).toEqual([
      800, 1200,
    ]);
    expect(after.refunds.find((r) => r.amount === 900)?.allocations).toHaveLength(1);
    await tutor
      .post(refundPath)
      .send(storedRefund(after, [1]))
      .expect(409);
  });

  it("should refund a retained standalone payment after deletion of its lesson and student", async () => {
    const lesson = await makeLesson(tutor, "2020-12-01T10:00:00Z", paid);
    await tutor.delete(`/lessons/${lesson.id}`).expect(200);
    await tutor.delete(`/students/${tutor.studentId}`).expect(200);
    const receipt = await prisma.paymentReceipt.findFirstOrThrow({ where: { tutorId: tutor.id } });
    const data = await getReceipt(tutor, receipt.id);
    await tutor
      .post(refundPath)
      .send(storedRefund(data, [100000]))
      .expect(200, { receiptId: receipt.id, affectedLessonIds: [] });
    expect((await getReceipt(tutor, receipt.id)).allocations).toMatchObject([
      { lessonId: null, refundedAmount: 1000 },
    ]);
  });

  it("should reject invalid input before storing a receipt, refund or operation", async () => {
    const lesson = await makeLesson(tutor, "2020-12-01T10:00:00Z", paid);
    const command = singleRefund(lesson);
    for (const patch of [
      { date: "2020-11-24" },
      { date: "2020-11-31" },
      { date: "2999-12-01" },
      { date: "2020-11-25T00:00:00Z" },
      { amountKopecks: 0 },
      { amountKopecks: -1 },
      { amountKopecks: 30001 },
      { requestId: "" },
      { requestId: "a".repeat(129) },
      { kind: "refund" },
      { expectedRevision: " " },
      { lessonId: null },
      { allocations: [] },
      { allocations: [command.allocations[0], { allocationId: lesson.id, amountKopecks: 0 }] },
    ])
      await tutor
        .post(refundPath)
        .send({ ...command, ...patch })
        .expect(400);
    const allocations = Array.from({ length: 501 }, (_, i) => ({
      allocationId: "allocation-" + i,
      amountKopecks: 1,
    }));
    await tutor
      .post(refundPath)
      .send({ ...command, amountKopecks: 501, allocations })
      .expect(400, { error: "В одном поступлении можно распределить до 500 уроков" });
    for (const partial of [
      { amountKopecks: 30000.1 },
      { allocations: [{ allocationId: lesson.id, amountKopecks: 30000.1 }] },
    ])
      await tutor
        .post(refundPath)
        .send({ ...command, ...partial })
        .expect(400, { error: "Укажите положительную сумму в копейках" });
    for (const invalid of [
      singleRefund(lesson, 100001),
      { ...command, lessonId: "other" },
      {
        ...command,
        allocations: [...command.allocations, { allocationId: "other", amountKopecks: 0 }],
      },
    ])
      await tutor.post(refundPath).send(invalid).expect(409);
    expect(await prisma.paymentReceipt.count({ where: { tutorId: tutor.id } })).toBe(0);
    expect(await prisma.paymentOperation.count({ where: { tutorId: tutor.id } })).toBe(0);
    await tutor
      .post(refundPath)
      .send({ ...command, date: "2020-11-25" })
      .expect(200);
  });
});
