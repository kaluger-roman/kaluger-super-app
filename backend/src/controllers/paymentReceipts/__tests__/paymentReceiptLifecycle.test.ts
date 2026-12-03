import { randomUUID } from "node:crypto";
import { prisma } from "../../../lib/prisma";
import type { IncomeHistoryReceiptDto } from "../../../types";
import {
  canCreateReceipt,
  createCommand,
  createPaymentTutor,
  makeLesson,
  makeShare,
} from "./fixtures";
import type { PaymentTutor } from "./fixtures";

const nextDay = (days: number, hour = 12) => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  date.setUTCHours(hour, 0, 0, 0);
  return date;
};

describe("payment receipt lifecycle", () => {
  let tutor: PaymentTutor;

  beforeEach(async () => {
    tutor = await createPaymentTutor();
  });

  afterEach(async () => {
    await prisma.user.deleteMany({ where: { id: tutor.id } });
  });

  it("rejects direct linked payment edits and releases lessons only through redistribution or confirmed void", async () => {
    const first = await makeLesson(tutor, "2026-11-30T10:00:00Z");
    const second = await makeLesson(tutor, "2026-12-03T10:00:00Z");
    const third = await makeLesson(tutor, "2026-12-04T10:00:00Z");
    const id = await canCreateReceipt(tutor, [first, second]);
    const uri = `/payment-receipts/${id}`;
    const initial: IncomeHistoryReceiptDto = (await tutor.get(uri).expect(200)).body;

    await tutor.put(`/lessons/${first.id}`).send({ isPaid: false }).expect(409);
    await tutor.put(`/lessons/${first.id}`).send({ receivedAmount: 2 }).expect(409);
    await tutor.put(`/lessons/${first.id}`).send({ paymentDate: null }).expect(409);
    await tutor
      .put(`/lessons/${first.id}`)
      .send({ price: 1400 })
      .expect(200)
      .expect((res) => {
        expect(res.body.lesson).toMatchObject({
          price: 1400,
          receivedAmount: 1000,
          paymentReceiptId: id,
        });
      });

    const current: IncomeHistoryReceiptDto = (await tutor.get(uri).expect(200)).body;
    const retained = current.allocations.find(({ lessonId }) => lessonId === second.id)!;
    const correction = {
      requestId: randomUUID(),
      expectedRevision: current.revision,
      date: "2026-12-01",
      amountKopecks: 200000,
      allocations: [
        { allocationId: retained.allocationId, amountKopecks: 120000 },
        makeShare(third, 80000),
      ],
    };
    await tutor
      .patch(uri)
      .send({ ...correction, expectedRevision: initial.revision })
      .expect(409);
    const corrected = await tutor.patch(uri).send(correction).expect(200);
    await tutor.patch(uri).send(correction).expect(200, corrected.body);
    expect(await prisma.lesson.findUnique({ where: { id: first.id } })).toMatchObject({
      isPaid: false,
      price: expect.anything(),
      paymentDate: null,
      receivedAmount: null,
    });
    const added = (await tutor.get(`/lessons/${third.id}`).expect(200)).body.lesson;
    expect(added).toMatchObject({
      isPaid: true,
      paymentDate: "2026-12-01T00:00:00.000Z",
      paymentReceiptId: id,
    });
    expect(Number(added.receivedAmount)).toBe(800);
    const kept = (await tutor.get(`/lessons/${second.id}`).expect(200)).body.lesson;
    expect(kept).toMatchObject({
      isPaid: true,
      paymentDate: "2026-12-01T00:00:00.000Z",
      paymentReceiptId: id,
    });
    expect(Number(kept.receivedAmount)).toBe(1200);
    const beforeVoid: IncomeHistoryReceiptDto = (await tutor.get(uri).expect(200)).body;
    expect(beforeVoid.date).toBe("2026-12-01");
    expect(beforeVoid.allocations.map(({ lessonId }) => lessonId).sort()).toEqual(
      [second.id, third.id].sort()
    );

    const cancel = {
      requestId: randomUUID(),
      expectedRevision: beforeVoid.revision,
      confirmedNoMoney: true,
    };
    await tutor
      .post(`${uri}/void`)
      .send({ ...cancel, confirmedNoMoney: false })
      .expect(400);
    await tutor.get(uri).expect(200);
    const voided = await tutor.post(`${uri}/void`).send(cancel).expect(200);
    await tutor.post(`${uri}/void`).send(cancel).expect(200, voided.body);
    await tutor.get(uri).expect(404);
    expect(await prisma.lesson.count({ where: { tutorId: tutor.id, isPaid: true } })).toBe(0);
  });

  it("transfers the allocated amount at the same receipt date and retains it on cancellation without a recipient", async () => {
    const source = await makeLesson(tutor, nextDay(1), { status: "SCHEDULED", price: 1200 });
    const other = await makeLesson(tutor, nextDay(2), { status: "SCHEDULED", price: 1500 });
    const recipient = await makeLesson(tutor, nextDay(3), { status: "SCHEDULED", price: 1200 });
    const command = createCommand(tutor, [makeShare(source, 100001), makeShare(other, 150000)]);
    const created = await tutor.post("/payment-receipts").send(command).expect(200);
    const id = String(created.body.receiptId);
    await tutor.put(`/lessons/${source.id}`).send({ status: "CANCELLED" }).expect(200);
    const transferred: IncomeHistoryReceiptDto = (
      await tutor.get(`/payment-receipts/${id}`).expect(200)
    ).body;
    expect(transferred).toMatchObject({
      date: command.date,
      receivedAmount: 2500.01,
      allocations: expect.arrayContaining([
        expect.objectContaining({ lessonId: recipient.id, receivedAmount: 1000.01 }),
      ]),
    });
    expect(await prisma.lesson.findUnique({ where: { id: source.id } })).toMatchObject({
      isPaid: false,
      receivedAmount: null,
      paymentDate: null,
    });
    await tutor.put(`/lessons/${other.id}`).send({ status: "CANCELLED" }).expect(200);
    const retained: IncomeHistoryReceiptDto = (
      await tutor.get(`/payment-receipts/${id}`).expect(200)
    ).body;
    expect(retained.allocations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          lessonId: other.id,
          lessonStatus: "CANCELLED",
          receivedAmount: 1500,
        }),
      ])
    );
    expect(await prisma.paymentReceipt.count({ where: { tutorId: tutor.id } })).toBe(1);
  });

  it("retains lesson snapshots through series deletion, archival and eventual student deletion", async () => {
    const seriesA = await makeLesson(tutor, nextDay(7), { status: "SCHEDULED", isRecurring: true });
    const seriesB = await makeLesson(tutor, nextDay(14), {
      status: "SCHEDULED",
      isRecurring: true,
    });
    const future = await makeLesson(tutor, nextDay(15), { status: "SCHEDULED" });
    const past = await makeLesson(tutor, "2026-11-29T10:00:00Z");
    const id = await canCreateReceipt(tutor, [seriesA, seriesB, future, past]);
    const uri = `/payment-receipts/${id}`;

    await tutor
      .delete(`/lessons/${seriesA.id}`)
      .send({ deleteAllFuture: true })
      .expect(200)
      .expect((res) => {
        expect(res.body.deleted).toBe(2);
      });
    await tutor.put(`/students/${tutor.studentId}/archive`).send({}).expect(200);
    const archived: IncomeHistoryReceiptDto = (await tutor.get(uri).expect(200)).body;
    expect(archived.receivedAmount).toBe(4000);
    expect(archived.student?.archived).toBe(true);
    expect(archived.allocations.filter(({ lessonId }) => lessonId === null)).toHaveLength(3);
    await tutor
      .put(`/lessons/${past.id}`)
      .send({ subject: "PHYSICS", isTaxExempt: true })
      .expect(200);

    await tutor.delete(`/students/${tutor.studentId}`).expect(200);
    const deleted: IncomeHistoryReceiptDto = (await tutor.get(uri).expect(200)).body;
    expect(deleted).toMatchObject({
      date: "2026-11-30",
      receivedAmount: 4000,
      student: null,
      studentId: null,
    });
    expect(deleted.allocations.filter(({ lessonId }) => lessonId === null)).toHaveLength(4);
    expect(deleted.allocations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          subject: "PHYSICS",
          lessonStartTime: past.startTime.toISOString(),
          lessonId: null,
        }),
      ])
    );
    const updated = await tutor
      .patch(uri)
      .send({
        requestId: randomUUID(),
        expectedRevision: deleted.revision,
        date: "2026-12-02",
        amountKopecks: 400000,
        allocations: deleted.allocations.map(({ allocationId }) => ({
          allocationId,
          amountKopecks: 100000,
        })),
      })
      .expect(200);
    expect(updated.body.affectedLessonIds).toEqual([]);
    await tutor
      .get(uri)
      .expect(200)
      .expect((res) => {
        expect(res.body).toMatchObject({ date: "2026-12-02", receivedAmount: 4000 });
      });
  });
});
