import {
  formatDate,
  formatPaymentLessonTime,
  formatTime,
  getLessonDisplayName,
  isPaymentDateMissing,
  isReceivedAmountMismatch,
  toDateKey,
} from "@shared";
import type { IncomeHistoryItem, Lesson, PaymentReceipt } from "@shared";

import type {
  RefundConflict,
  RefundPayment,
  RefundRequest,
  RefundTarget,
} from "./paymentRefunds.types";

const subtractMoney = (amount: number, deduction: number) =>
  (Math.round(amount * 100) - Math.round(deduction * 100)) / 100;

export const lessonBalance = (lesson: Lesson) => {
  const amountKnown = lesson.receivedAmount != null;
  const received = lesson.isPaid ? Number(lesson.receivedAmount ?? 0) : 0;
  const returned = lesson.refundedAmount ?? 0;
  const retained = subtractMoney(received, returned);
  // Treat old closed marks as settled until their received amount is known.
  const mismatch = lesson.isPaid && amountKnown && isReceivedAmountMismatch(retained, lesson.price);
  const remaining =
    lesson.isPaid && !amountKnown ? 0 : Math.max(0, subtractMoney(lesson.price ?? 0, retained));
  return { received, returned, retained, remaining, mismatch };
};

export const hasLinkedPayment = (lesson: Lesson | undefined): boolean =>
  Boolean(lesson?.paymentReceiptId || lesson?.paymentAllocations?.length);

export const canRecordLessonReceipt = (lesson: Lesson): boolean =>
  lesson.status !== "CANCELLED" && (lesson.price ?? 0) > 0 && lessonBalance(lesson).remaining > 0;

export const hasMultipleLessonPayments = (lesson: Lesson): boolean =>
  (lesson.paymentAllocations?.length ?? 0) > 1;

export const getLessonReceiptTaxes = (lesson: Lesson) => {
  const allocations =
    lesson.paymentAllocations?.filter(
      ({ amount, refundedAmount }) => Math.round(amount * 100) > Math.round(refundedAmount * 100)
    ) ?? [];
  const exempt = allocations.some((allocation) => allocation.isTaxExempt);
  const taxed = allocations.some((allocation) => !allocation.isTaxExempt);
  return {
    mixed: exempt && taxed,
    exempt: allocations.length ? exempt && !taxed : Boolean(lesson.isTaxExempt),
  };
};

export const refundDay = (day: string) => formatDate(new Date(`${day}T00:00:00`));

export const getRefundBalance = (payment: RefundPayment) => {
  const returned =
    payment.records.reduce((sum, record) => sum + Math.round(record.amount * 100), 0) / 100;
  return { returned, available: subtractMoney(payment.amount, returned) };
};

export const lessonTitle = (time: string) =>
  formatPaymentLessonTime({ date: toDateKey(time), time: formatTime(time) });

const singlePayment = (
  id: string,
  revision: string,
  student: string,
  paymentDate: string | null | undefined,
  start: string,
  amount: number
): RefundPayment => ({
  kind: "single",
  id,
  revision,
  student,
  amount,
  paidOn: toDateKey(paymentDate ?? start),
  dateMissing: !paymentDate,
  records: [],
  parts: [
    { id, lessonId: id, received: amount, amount, title: lessonTitle(start), deleted: false },
  ],
});

export const lessonPayment = (lesson: Lesson) =>
  singlePayment(
    lesson.id,
    lesson.updatedAt,
    getLessonDisplayName(lesson) || "Ученик удалён",
    lesson.paymentDate,
    lesson.startTime,
    lessonBalance(lesson).received
  );

export const receiptPayment = (payment: PaymentReceipt): RefundPayment => ({
  kind: "receipt",
  id: payment.id,
  revision: payment.revision,
  student: payment.studentName,
  paidOn: payment.date,
  dateMissing: isPaymentDateMissing(payment),
  amount: payment.receivedAmount,
  records: payment.refunds,
  parts: payment.allocations.map((item) => ({
    id: item.allocationId,
    lessonId: item.lessonId,
    title: lessonTitle(item.lessonStartTime),
    received: item.receivedAmount,
    deleted: item.lessonId === null,
    amount: subtractMoney(item.receivedAmount, item.refundedAmount),
  })),
});

export const historyPayment = (payment: IncomeHistoryItem) =>
  payment.kind === "receipt"
    ? receiptPayment(payment)
    : singlePayment(
        payment.id,
        payment.revision,
        payment.student?.name ?? payment.prospectName ?? "Ученик удалён",
        payment.paymentDate,
        payment.lessonStartTime,
        payment.receivedAmount
      );

export const isFromReceipt = (target: RefundTarget | null) =>
  target?.location === "receipt" || (target?.location === "details" && target.fromReceipt === true);

export const sourceError = (target: RefundTarget, payment: RefundPayment) => {
  if (target.location === "details" || target.location === "blocked") {
    if (!payment.records.some((record) => !target.refundId || record.id === target.refundId))
      return "Этот возврат уже недоступен. Обновите данные.";
    return null;
  }
  if (target.lessonId) {
    const part = payment.parts.find((item) => item.lessonId === target.lessonId);
    if (!part) return "Оплата больше не связана с этим уроком.";
    if (part.amount <= 0) return "За этот урок можно вернуть 0 ₽.";
  }
  return getRefundBalance(payment).available > 0
    ? null
    : "Остаток оплаты — 0 ₽. Вернуть больше нельзя.";
};

export const lessonRefundRequest = (lesson: Lesson): RefundRequest => ({
  target: {
    kind: lesson.paymentReceiptId ? "receipt" : "single",
    id: lesson.paymentReceiptId ?? lesson.id,
    lessonId: lesson.id,
    location: "lesson",
  },
  source: lesson.paymentReceiptId ? undefined : lessonPayment(lesson),
});

export const lessonReceiptRefundRequest = ({
  lessonId,
  receiptId,
}: {
  lessonId: string;
  receiptId: string;
}): RefundRequest => ({
  target: { kind: "receipt", id: receiptId, lessonId, location: "lesson" },
});

export const refundConflictRefresh = ({ target, payment }: RefundConflict) => {
  const ids = [
    target.lessonId,
    target.kind === "single" ? target.id : null,
    ...(payment?.parts.map((part) => part.lessonId) ?? []),
  ];
  return {
    receiptId:
      payment?.kind === "receipt" ? payment.id : target.kind === "receipt" ? target.id : null,
    affectedLessonIds: Array.from(new Set(ids.filter((id): id is string => Boolean(id)))),
  };
};
