import { randomUUID } from "node:crypto";
import { prisma } from "../../../lib/prisma";
import * as paymentLedger from "../../../services/paymentLedger";
import { createPaymentTutor, makeLesson } from "./fixtures";
import type { PaymentTutor } from "./fixtures";
import { getReceipt, paid, refundPath, singleRefund, storedRefund } from "./refundFixtures";

describe("lesson refund read snapshot", () => {
  let tutor: PaymentTutor;
  beforeEach(async () => {
    tutor = await createPaymentTutor();
  });
  afterEach(async () => {
    await prisma.user.delete({ where: { id: tutor.id } });
  });

  it.each(["detail", "list", "cancellation"] as const)(
    "should read the payment and refund data from the same database snapshot in the %s",
    async (entry) => {
      const lesson = await makeLesson(tutor, "2020-11-25T10:00:00Z", paid);
      const recorded = await tutor.post(refundPath).send(singleRefund(lesson)).expect(200);
      const initial = await getReceipt(tutor, recorded.body.receiptId);
      const originalSnapshot = paymentLedger.withPaymentSnapshot;
      let concurrentWriteCompleted = false;
      const snapshot = jest
        .spyOn(paymentLedger, "withPaymentSnapshot")
        .mockImplementationOnce((read) =>
          originalSnapshot(async (tx) => {
            await tx.lesson.findUniqueOrThrow({ where: { id: lesson.id }, select: { id: true } });

            await tutor
              .patch(`/payment-receipts/${initial.id}`)
              .send({
                requestId: randomUUID(),
                expectedRevision: initial.revision,
                date: initial.date,
                amountKopecks: 200000,
                allocations: [
                  { allocationId: initial.allocations[0].allocationId, amountKopecks: 200000 },
                ],
              })
              .expect(200);
            const increased = await getReceipt(tutor, initial.id);
            await tutor
              .post(refundPath)
              .send(storedRefund(increased, [120000]))
              .expect(200);
            concurrentWriteCompleted = true;
            return read(tx);
          })
        );
      const endpoint = {
        detail: `/lessons/${lesson.id}`,
        list: "/lessons?noPagination=true",
        cancellation: `/lessons/${lesson.id}/cancellation-info`,
      }[entry];
      const fromResponse = async () => {
        const response = await tutor.get(endpoint).expect(200);
        if (entry === "cancellation") return response.body.cancellationInfo;
        return entry === "detail" ? response.body.lesson : response.body.lessons[0];
      };
      const expectedPayment = (
        receivedAmount: number,
        refundedAmount: number,
        refundRevision: number
      ) =>
        entry === "cancellation"
          ? {
              kind: "refund",
              receivedAmount,
              refundedAmount,
              remainingAmount: receivedAmount - refundedAmount,
            }
          : {
              id: lesson.id,
              paymentReceiptId: initial.id,
              receivedAmount,
              refundedAmount,
              refundRevision,
            };
      try {
        expect(await fromResponse()).toMatchObject(expectedPayment(1000, 300, 1));
        expect(concurrentWriteCompleted).toBe(true);
      } finally {
        snapshot.mockRestore();
      }

      expect(await fromResponse()).toMatchObject(expectedPayment(2000, 1500, 2));
    }
  );
});
