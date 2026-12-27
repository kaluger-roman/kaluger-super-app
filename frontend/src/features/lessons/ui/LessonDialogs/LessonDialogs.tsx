import type { FC } from "react";

import { useGate, useUnit } from "effector-react";

import { ConfirmDialog, LessonDeleteDialog, RescheduleDialog } from "@shared";

import { lessonsModel, PaymentDialogsGate } from "../../models";
import { LessonForm } from "../LessonForm";
import { LessonPaymentDialog } from "../LessonPaymentDialog";
import { LessonViewDialog } from "../LessonViewDialog";
import { PaymentReceiptDialog } from "../PaymentReceiptDialog";
import { RefundDialogs, RefundCancellation } from "../PaymentRefund";

export const LessonDialogs: FC = () => {
  useGate(PaymentDialogsGate);
  const confirmDialog = useUnit(lessonsModel.$confirmDialog);
  const viewing = useUnit(lessonsModel.$isViewDialogOpen);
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

      <RefundDialogs />
      <RefundCancellation />

      <ConfirmDialog
        open={!viewing && confirmDialog.open}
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
