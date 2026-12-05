import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../../lib/prisma";
import type { IncomeHistoryDto, IncomeHistoryReceiptDto } from "../../../types";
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

const waitForBlockedDeletion = async (tx: Prisma.TransactionClient) => {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const [result] = await tx.$queryRaw<{ blocked: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM pg_locks WHERE NOT granted
          AND pg_backend_pid() = ANY(pg_blocking_pids(pid))
      ) AS blocked
    `;
    if (result.blocked) return;
    await delay(10);
  }
  throw new Error("Lesson deletion did not wait for the fixture transaction");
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

  it("preserves each positive standalone payment through series deletion, archival and student removal", async () => {
    await prisma.student.update({
      where: { id: tutor.studentId },
      data: { commissionAmount: 900 },
    });
    const paid = { isPaid: true, paymentDate: new Date("2026-11-30T10:00:00.000Z") };
    const scheduled = { status: "SCHEDULED" } as const;
    const recurring = { ...scheduled, isRecurring: true };
    const seriesA = await makeLesson(tutor, nextDay(7), {
      ...recurring,
      ...paid,
      receivedAmount: 500,
    });
    await makeLesson(tutor, nextDay(14), { ...recurring, ...paid, receivedAmount: 600 });
    await makeLesson(tutor, nextDay(21), { ...recurring, ...paid, receivedAmount: 0 });
    await makeLesson(tutor, nextDay(28), recurring);
    await makeLesson(tutor, nextDay(2), { ...scheduled, ...paid, receivedAmount: 700 });
    await makeLesson(tutor, "2026-11-29T10:00:00Z", {
      ...paid,
      receivedAmount: 800,
      prospectName: "Имя пробного урока",
    });

    const getReceipts = async () => {
      const { body } = await tutor
        .get("/statistics/income-history")
        .query({
          startDate: "2026-11-29T21:00:00.000Z",
          endDate: "2026-11-30T20:59:59.999Z",
        })
        .expect(200);
      const history: IncomeHistoryDto = body;
      expect(history.summary).toMatchObject({ total: 2600, count: 4 });
      return history.days[0].entries
        .filter((entry) => entry.kind === "receipt")
        .sort((a, b) => a.receivedAmount - b.receivedAmount);
    };

    expect(await getReceipts()).toEqual([]);
    await tutor
      .delete(`/lessons/${seriesA.id}`)
      .send({ deleteAllFuture: true })
      .expect(200)
      .expect((res) => expect(res.body.deleted).toBe(4));
    const afterSeries = await getReceipts();
    expect(afterSeries.map(({ receivedAmount }) => receivedAmount)).toEqual([500, 600]);

    await tutor.put(`/students/${tutor.studentId}/archive`).send({}).expect(200);
    const afterArchive = await getReceipts();
    expect(afterArchive.map(({ receivedAmount }) => receivedAmount)).toEqual([500, 600, 700]);
    for (const receipt of afterArchive) {
      expect(receipt.student?.archived).toBe(true);
      expect(receipt.allocations).toMatchObject([
        { lessonId: null, hasPaymentDate: true, commissionCredit: null },
      ]);
    }

    await tutor.delete(`/students/${tutor.studentId}`).expect(200);
    const afterDeletion = await getReceipts();
    expect(afterDeletion.map(({ receivedAmount }) => receivedAmount)).toEqual([500, 600, 700, 800]);
    for (const receipt of afterDeletion) {
      expect(receipt).toMatchObject({
        studentName: "Ученик удалён",
        studentId: null,
        allocations: [{ lessonId: null, commissionCredit: null }],
      });
    }
    const lastShare = await prisma.paymentAllocation.findFirstOrThrow({
      where: { receiptId: afterDeletion[3].id },
    });
    expect(lastShare.deletedCommissionCredit?.toNumber()).toBe(800);
  });

  it("keeps the name of a deleted paid trial lesson without a student", async () => {
    const trial = await makeLesson(tutor, "2026-11-30T12:00:00Z", {
      studentId: null,
      prospectName: "Пётр",
      isPaid: true,
      receivedAmount: 500,
    });

    await tutor.delete(`/lessons/${trial.id}`).expect(200);

    const receipt = await prisma.paymentReceipt.findFirstOrThrow({ where: { tutorId: tutor.id } });
    await tutor
      .get(`/payment-receipts/${receipt.id}`)
      .expect(200)
      .expect((res) => {
        expect(res.body).toMatchObject({
          receivedAmount: 500,
          studentName: "Пётр",
          studentId: null,
          student: null,
          allocations: [{ lessonId: null }],
        });
      });
  });

  it("preserves a paid amount filled while deletion waits for the lesson row", async () => {
    const lesson = await makeLesson(tutor, "2026-11-30T10:00:00.000Z", { isPaid: true });
    const { deletion } = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "lessons" WHERE "id" = ${lesson.id} FOR UPDATE`;
      const deletion = tutor.delete(`/lessons/${lesson.id}`).then((response) => response);
      await waitForBlockedDeletion(tx);
      await tx.lesson.update({ where: { id: lesson.id }, data: { receivedAmount: 1000 } });
      return { deletion };
    });
    expect((await deletion).status).toBe(200);
    const receipt = await prisma.paymentReceipt.findFirstOrThrow({ where: { tutorId: tutor.id } });
    expect(receipt.amount.toNumber()).toBe(1000);
  });

  it("captures the commission written before concurrent lesson deletion", async () => {
    const lesson = await makeLesson(tutor, "2026-11-30T10:00:00.000Z", {
      isPaid: true,
      receivedAmount: 1000,
    });
    const { deletion } = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "students" WHERE "id" = ${tutor.studentId} FOR UPDATE`;
      const deletion = tutor.delete(`/lessons/${lesson.id}`).then((response) => response);
      await waitForBlockedDeletion(tx);
      await tx.student.update({ where: { id: tutor.studentId }, data: { commissionAmount: 600 } });
      return { deletion };
    });
    expect((await deletion).status).toBe(200);
    const receipt = await prisma.paymentReceipt.findFirstOrThrow({ where: { tutorId: tutor.id } });
    const details: IncomeHistoryReceiptDto = (
      await tutor.get(`/payment-receipts/${receipt.id}`).expect(200)
    ).body;
    expect(details.allocations).toMatchObject([{ lessonId: null, commissionCredit: 600 }]);
  });

  it("locks the student before paid lessons during student deletion", async () => {
    const lesson = await makeLesson(tutor, "2026-11-30T10:00:00.000Z", {
      isPaid: true,
      receivedAmount: 1000,
    });
    let deletion: Promise<number> | undefined;
    try {
      await prisma.$transaction(async (tx) => {
        // Call records lock the student first and then take a shared lock on the lesson.
        await tx.$queryRaw`SELECT "id" FROM "students" WHERE "id" = ${tutor.studentId} FOR KEY SHARE`;
        deletion = tutor.delete(`/students/${tutor.studentId}`).then(({ status }) => status);
        await waitForBlockedDeletion(tx);
        const rows = await tx.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "lessons" WHERE "id" = ${lesson.id} FOR SHARE NOWAIT
        `;
        expect(rows).toEqual([{ id: lesson.id }]);
      });
    } finally {
      await deletion;
    }
    expect(await deletion).toBe(200);
    const receipt = await prisma.paymentReceipt.findFirstOrThrow({ where: { tutorId: tutor.id } });
    expect(receipt.amount.toNumber()).toBe(1000);
  });

  it("keeps an inferred payment date on the same day and clears the hint when the day is corrected", async () => {
    await prisma.user.update({
      where: { id: tutor.id },
      data: {
        taxEnabled: true,
        taxRatePeriods: {
          create: [
            { startDate: new Date("2026-11-01T00:00:00.000Z"), rate: 4 },
            { startDate: new Date("2026-11-30T00:00:00.000Z"), rate: 6 },
          ],
        },
      },
    });
    const originalTax = { kind: "TAXED", rate: 4, amount: 24 };
    const legacy = await makeLesson(tutor, "2026-11-29T22:17:00.000Z", {
      isPaid: true,
      receivedAmount: 600,
    });
    const explicit = await makeLesson(tutor, "2026-11-30T12:00:00.000Z", {
      isPaid: true,
      receivedAmount: 900,
      paymentDate: new Date("2026-11-30T10:00:00.000Z"),
    });
    await tutor.delete(`/lessons/${legacy.id}`).expect(200);
    const saved = await prisma.paymentReceipt.findFirstOrThrow({ where: { tutorId: tutor.id } });
    const getReceipt = async (id: string): Promise<IncomeHistoryReceiptDto> =>
      (await tutor.get(`/payment-receipts/${id}`).expect(200)).body;
    const correctDate = (receipt: IncomeHistoryReceiptDto, date: string) =>
      tutor
        .patch(`/payment-receipts/${receipt.id}`)
        .send({
          requestId: randomUUID(),
          expectedRevision: receipt.revision,
          date,
          amountKopecks: 60000,
          allocations: [
            { allocationId: receipt.allocations[0].allocationId, amountKopecks: 60000 },
          ],
        })
        .expect(200);
    const initial = await getReceipt(saved.id);
    expect(initial.allocations).toMatchObject([{ hasPaymentDate: false, tax: originalTax }]);
    await correctDate(initial, "2026-11-30");
    const unchanged = await getReceipt(saved.id);
    expect(unchanged.allocations).toMatchObject([{ hasPaymentDate: false, tax: originalTax }]);

    const merged = await tutor
      .post("/payment-receipts/merge")
      .send({
        requestId: randomUUID(),
        date: "2026-11-30",
        amountKopecks: 150000,
        sources: [
          { kind: "receipt", id: saved.id, revision: unchanged.revision, amountKopecks: 60000 },
          {
            kind: "single",
            id: explicit.id,
            revision: explicit.updatedAt.toISOString(),
            amountKopecks: 90000,
          },
        ],
      })
      .expect(200);
    const grouped = await getReceipt(merged.body.receiptId);
    expect(grouped.allocations).toMatchObject([
      { hasPaymentDate: false, lessonId: null, tax: originalTax },
      { hasPaymentDate: true, lessonId: explicit.id, tax: { kind: "TAXED", rate: 6, amount: 54 } },
    ]);

    const split = await tutor
      .post(`/payment-receipts/${grouped.id}/split`)
      .send({
        requestId: randomUUID(),
        expectedRevision: grouped.revision,
        dates: grouped.allocations.map(({ allocationId }) => ({
          allocationId,
          date: "2026-11-30",
        })),
      })
      .expect(200);
    const receiptIds: string[] = split.body.receiptIds;
    const receipts = await Promise.all(receiptIds.map(getReceipt));
    const inferred = receipts.find(({ receivedAmount }) => receivedAmount === 600)!;
    expect(inferred.allocations).toMatchObject([{ hasPaymentDate: false, tax: originalTax }]);

    await correctDate(inferred, "2026-11-30");
    const editedOnSameDay = await getReceipt(inferred.id);
    expect(editedOnSameDay.allocations).toMatchObject([
      { hasPaymentDate: false, tax: originalTax },
    ]);

    await correctDate(editedOnSameDay, "2026-12-01");
    const corrected = await getReceipt(inferred.id);
    expect(corrected).toMatchObject({
      date: "2026-12-01",
      allocations: [
        { hasPaymentDate: true, lessonId: null, tax: { kind: "TAXED", rate: 6, amount: 36 } },
      ],
    });
  });
});
