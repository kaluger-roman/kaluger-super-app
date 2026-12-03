import type { FC } from "react";

import { useGate, useUnit } from "effector-react";

import { ConfirmDialog, LessonDeleteDialog, RescheduleDialog } from "@shared";

import { lessonsModel, PaymentDialogsGate } from "../../models";
import { LessonForm } from "../LessonForm";
import { LessonPaymentDialog } from "../LessonPaymentDialog";
import { LessonViewDialog } from "../LessonViewDialog";
import { PaymentReceiptDialog } from "../PaymentReceiptDialog";

export const LessonDialogs: FC = () => {
  useGate(PaymentDialogsGate);
  const confirmDialog = useUnit(lessonsModel.$confirmDialog);
  const isRescheduling = useUnit(lessonsModel.$isRescheduling);
  const actions = useUnit({
    confirmDialogClosed: lessonsModel.confirmDialogClosed,
    deleteRequested: lessonsModel.lessonDeleteRequestedFromDialog,
    rescheduleRequested: lessonsModel.lessonRescheduleRequestedFromDialog,
  });

  return (
    <>
      <LessonForm />

      <LessonViewDialog />

      <LessonPaymentDialog />

      <PaymentReceiptDialog />

      <ConfirmDialog
        open={confirmDialog.open}
        onClose={actions.confirmDialogClosed}
        onConfirm={confirmDialog.action}
        title={confirmDialog.title}
        message={confirmDialog.message}
        severity={confirmDialog.severity}
      />

      <LessonDeleteDialog
        onConfirm={(deleteAllFuture) => actions.deleteRequested({ deleteAllFuture })}
      />

      <RescheduleDialog
        onConfirm={(newStartTime, newEndTime) =>
          actions.rescheduleRequested({ newStartTime, newEndTime })
        }
        isLoading={isRescheduling}
      />
    </>
  );
};
