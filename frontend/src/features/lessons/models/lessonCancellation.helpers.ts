import { formatDateLong, formatTime } from "@shared";
import type {
  Lesson,
  LessonCancellationInfo,
  MultiplePaymentCancellationInfo,
  UpdateLessonDto,
} from "@shared";

import type { CancellationCommand, CancellationState } from "./lessonCancellation.types";

const KEPT_PAYMENT_NOTE =
  "Оплата останется у этого урока: следующего неоплаченного урока с той же стоимостью нет.";

const multiplePaymentMessage = (question: string, info: MultiplePaymentCancellationInfo) => {
  const payments = info.payments
    .map(({ amount, date }) => `${amount} ₽ · ${date ? formatDateLong(date) : "дата не указана"}`)
    .join("\n");
  const description = `Поступления на общую сумму ${info.receivedAmount} ₽:\n${payments}`;
  const next = info.nextLesson;
  if (!next) return `${question}\n\n${description}\n\nПоступления останутся за этим уроком.`;
  return `${question}\n\n${description}\n\nВсе поступления будут перенесены на следующий урок с сохранением дат и налоговых отметок:\n\n📅 ${formatDateLong(next.nextLessonStartTime)} в ${formatTime(next.nextLessonStartTime)}\n👤 ${next.nextLessonStudentName}`;
};

export const cancellationMessage = (lesson: Lesson, info: LessonCancellationInfo) => {
  const question = "Вы уверены, что хотите отменить этот урок?";
  if (!info) return lesson.isPaid ? `${question}\n\n${KEPT_PAYMENT_NOTE}` : question;
  if ("kind" in info)
    return info.kind === "multiple" ? multiplePaymentMessage(question, info) : null;
  const { nextLessonStartTime, nextLessonStudentName, transferAmount, transferDate } = info;
  const formattedDate = formatDateLong(nextLessonStartTime);
  const formattedTime = formatTime(nextLessonStartTime);
  const formattedTransferDate = formatDateLong(transferDate);
  return `${question}\n\nОплата в размере ${transferAmount} ₽ от ${formattedTransferDate} будет перенесена на следующий урок:\n\n📅 ${formattedDate} в ${formattedTime}\n👤 ${nextLessonStudentName}`;
};

export const prepareCancellation = ({
  lesson,
  info,
  choice,
  loading,
  pending,
}: CancellationState): CancellationCommand | null => {
  if (!lesson || loading || pending) return null;
  const data: UpdateLessonDto = { status: "CANCELLED" };
  if (info && "kind" in info) {
    const decision =
      info.kind === "multiple"
        ? info.nextLesson
          ? "transfer"
          : "stay"
        : info.nextLesson && info.remainingAmount > 0
          ? choice
          : "stay";
    if (!decision) return null;
    data.refundCancellation = { choice: decision, expectedRevision: info.revision };
  }
  return { id: lesson.id, data };
};
