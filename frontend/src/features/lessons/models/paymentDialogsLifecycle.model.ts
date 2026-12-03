import { sample } from "effector";
import { createGate } from "effector-react";

import * as paymentReceiptsModel from "./paymentReceipts.model";
import * as paymentWizardModel from "./paymentWizard.model";

export const PaymentDialogsGate = createGate();
sample({
  clock: PaymentDialogsGate.close,
  target: [paymentReceiptsModel.receiptDialogClosed, paymentWizardModel.paymentWizardClosed],
});
