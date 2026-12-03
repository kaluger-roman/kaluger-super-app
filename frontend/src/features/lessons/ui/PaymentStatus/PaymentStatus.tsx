import type { ChangeEvent, FC } from "react";

import { Switch } from "@mui/material";
import { useUnit } from "effector-react";

import type { Lesson } from "@shared";
import { ConfirmStatusDialog, getLessonDisplayName } from "@shared";

import * as paymentStatusModel from "./PaymentStatus.model";
import * as Styled from "./PaymentStatus.styled";
import { paymentReceiptsModel, paymentWizardModel } from "../../models";
import * as lessonActionsModel from "../../models/lessonActions.model";
import type { LessonPaymentChange } from "../../models/paymentWizard.types";

type PaymentStatusProps = {
  lesson: Lesson;
  size?: "small" | "medium";
  showLabel?: boolean;
  onPaymentChange?: LessonPaymentChange;
  groupAvailable?: boolean;
};

export const PaymentStatus: FC<PaymentStatusProps> = ({
  lesson,
  size = "medium",
  showLabel = true,
  onPaymentChange,
  groupAvailable = true,
}) => {
  const confirmDialogOpen = useUnit(paymentStatusModel.$isOpen);
  const pendingPaymentStatus = useUnit(paymentStatusModel.$pendingStatus);
  const actions = useUnit({
    lessonPaymentChanged: lessonActionsModel.lessonPaymentChanged,
    confirmDialogOpened: paymentStatusModel.confirmDialogOpened,
    confirmDialogClosed: paymentStatusModel.confirmDialogClosed,
    lessonPaymentOpened: paymentWizardModel.lessonPaymentOpened,
    receiptDialogOpened: paymentReceiptsModel.receiptDialogOpened,
  });

  if (!lesson.price || lesson.status === "CANCELLED") return null;

  const handlePaymentToggle = (next: boolean) => {
    if (lesson.paymentReceiptId) {
      actions.receiptDialogOpened(lesson.paymentReceiptId);
    } else if (next) {
      actions.lessonPaymentOpened({
        kind: "lesson",
        lesson,
        groupStudentId: groupAvailable ? lesson.studentId : null,
        onPaymentChange,
      });
    } else {
      actions.confirmDialogOpened({ isPaid: false });
    }
  };

  const handleConfirmRemoval = () => {
    if (onPaymentChange) onPaymentChange(lesson.id, false, undefined, undefined);
    else
      actions.lessonPaymentChanged({
        lessonId: lesson.id,
        isPaid: false,
        paymentDate: undefined,
        receivedAmount: undefined,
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
        open={confirmDialogOpen && pendingPaymentStatus === false}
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
