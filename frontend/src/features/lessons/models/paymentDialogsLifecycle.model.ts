import { sample } from "effector";
import { createGate } from "effector-react";

import * as cancellation from "./lessonCancellation.model";
import * as dialogs from "./lessonsConfirmDialog.model";
import * as paymentReceiptsModel from "./paymentReceipts.model";
import * as paymentWizardModel from "./paymentWizard.model";

export const PaymentDialogsGate = createGate();
sample({
  clock: PaymentDialogsGate.close,
  target: [
    cancellation.cancellationClosed,
    dialogs.confirmDialogClosed,
    paymentReceiptsModel.receiptDialogClosed,
    paymentWizardModel.paymentWizardClosed,
  ],
});
