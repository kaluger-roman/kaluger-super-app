import { useUnit } from "effector-react";

import { paymentRefundsModel, refundDraftModel } from "../../../models";

export const useRefundDraft = () => {
  const payment = useUnit(paymentRefundsModel.$source);
  const error = useUnit(paymentRefundsModel.$error);
  const draft = useUnit(refundDraftModel.$draft);
  const validation = useUnit(refundDraftModel.$validation);
  const pending = useUnit(refundDraftModel.createRefundFx.pending);
  const actions = useUnit({
    setAmount: refundDraftModel.amountChanged,
    setDay: refundDraftModel.dayChanged,
    openAllocation: refundDraftModel.allocationOpened,
    fillFullBalance: refundDraftModel.fullBalanceSelected,
    close: paymentRefundsModel.refundClosed,
    save: refundDraftModel.refundSubmitted,
  });
  if (!payment || !draft || !validation) return null;
  return {
    ...draft,
    ...validation,
    ...actions,
    payment,
    error,
    pending,
    allocation: {
      rows: validation.rows,
      hasInvalidShares: validation.hasInvalidShares,
      difference: validation.difference,
      total: validation.total,
      allocated: validation.allocated,
      fillFullBalance: actions.fillFullBalance,
    },
  };
};
