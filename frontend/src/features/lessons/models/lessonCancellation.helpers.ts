import { formatDateLong, formatTime } from "@shared";
import type { Lesson, LessonCancellationInfo, UpdateLessonDto } from "@shared";

import type { CancellationCommand, CancellationState } from "./lessonCancellation.types";

const KEPT_PAYMENT_NOTE =
  "Оплата останется у этого урока: следующего неоплаченного урока с той же стоимостью нет.";

export const cancellationMessage = (lesson: Lesson, info: LessonCancellationInfo) => {
  const question = "Вы уверены, что хотите отменить этот урок?";
  if (!info) return lesson.isPaid ? `${question}\n\n${KEPT_PAYMENT_NOTE}` : question;
  if ("kind" in info) return null;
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
  if (info) {
    const decision = info.nextLesson && info.remainingAmount > 0 ? choice : "stay";
    if (!decision) return null;
    data.refundCancellation = { choice: decision, expectedRevision: info.revision };
  }
  return { id: lesson.id, data };
};
