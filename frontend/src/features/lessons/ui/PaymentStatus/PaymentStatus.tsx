import type { ChangeEvent, FC } from "react";

import { Switch } from "@mui/material";
import { useUnit } from "effector-react";

import type { Lesson } from "@shared";
import { ConfirmStatusDialog, getLessonDisplayName, notificationsModel } from "@shared";

import * as paymentStatusModel from "./PaymentStatus.model";
import * as Styled from "./PaymentStatus.styled";
import {
  hasLinkedPayment,
  lessonsModel,
  paymentReceiptsModel,
  paymentWizardModel,
} from "../../models";
import type { EditorPaymentTerms, LessonPaymentChange } from "../../models";

type PaymentStatusProps = {
  lesson: Lesson;
  size?: "small" | "medium";
  showLabel?: boolean;
  onPaymentChange?: LessonPaymentChange;
  groupAvailable?: boolean;
  receiptAvailable?: boolean;
  editorTerms?: EditorPaymentTerms;
};

export const PaymentStatus: FC<PaymentStatusProps> = ({
  lesson,
  size = "medium",
  showLabel = true,
  onPaymentChange,
  groupAvailable = true,
  receiptAvailable = true,
  editorTerms,
}) => {
  const confirmDialogOpen = useUnit(paymentStatusModel.$isOpen);
  const pendingPaymentStatus = useUnit(paymentStatusModel.$pendingStatus);
  const pendingVersion = useUnit(paymentStatusModel.$pendingVersion);
  const pendingLessonId = useUnit(paymentStatusModel.$pendingLessonId);
  const actions = useUnit({
    lessonPaymentChanged: lessonsModel.lessonPaymentChanged,
    confirmDialogOpened: paymentStatusModel.confirmDialogOpened,
    confirmDialogClosed: paymentStatusModel.confirmDialogClosed,
    lessonPaymentOpened: paymentWizardModel.lessonPaymentOpened,
    receiptDialogOpened: paymentReceiptsModel.receiptDialogOpened,
    viewLesson: lessonsModel.viewDialogOpened,
    showWarning: notificationsModel.showWarningEvent,
  });

  if (!lesson.price || lesson.status === "CANCELLED") return null;

  const handlePaymentToggle = (next: boolean) => {
    if (lesson.paymentReceiptId) {
      actions.receiptDialogOpened(lesson.paymentReceiptId);
    } else if (hasLinkedPayment(lesson)) {
      actions.viewLesson(lesson);
    } else if (next) {
      actions.lessonPaymentOpened({
        kind: "lesson",
        lesson,
        groupStudentId: groupAvailable ? lesson.studentId : null,
        onPaymentChange,
        receiptAvailable,
        editorTerms,
      });
    } else {
      actions.confirmDialogOpened({
        isPaid: false,
        lessonId: lesson.id,
        expectedPaymentUpdatedAt: lesson.updatedAt,
      });
    }
  };

  const handleConfirmRemoval = () => {
    if (pendingLessonId !== null && pendingLessonId !== lesson.id) {
      actions.confirmDialogClosed();
      return;
    }
    if (onPaymentChange) {
      if (pendingVersion === lesson.updatedAt) {
        onPaymentChange(lesson.id, false, undefined, undefined);
      } else {
        actions.showWarning("Оплата урока изменилась. Проверьте сумму и подтвердите ещё раз.");
      }
    } else
      actions.lessonPaymentChanged({
        lessonId: lesson.id,
        isPaid: false,
        paymentDate: undefined,
        receivedAmount: undefined,
        expectedPaymentUpdatedAt: pendingVersion ?? lesson.updatedAt,
      });
    actions.confirmDialogClosed();
  };

  return (
    <>
      <Styled.StyledFormControlLabel
        onClick={(event) => event.stopPropagation()}
        $isPaid={lesson.isPaid}
        control={
          <Switch
            checked={lesson.isPaid}
            onChange={(_event: ChangeEvent<HTMLInputElement>, next: boolean) =>
              handlePaymentToggle(next)
            }
            size={size}
            color={lesson.isPaid ? "success" : "error"}
          />
        }
        label={showLabel ? (lesson.isPaid ? "Оплачено" : "Не оплачено") : undefined}
      />
      <ConfirmStatusDialog
        open={
          confirmDialogOpen &&
          pendingPaymentStatus === false &&
          (pendingLessonId === null || pendingLessonId === lesson.id)
        }
        title="Отметить как неоплачено"
        description={
          <>
            Вы уверены, что хотите отметить урок как неоплаченный? Урок:{" "}
            <strong>{getLessonDisplayName(lesson)}</strong>
          </>
        }
        confirmColor="warning"
        onConfirm={handleConfirmRemoval}
        onClose={actions.confirmDialogClosed}
      />
    </>
  );
};
