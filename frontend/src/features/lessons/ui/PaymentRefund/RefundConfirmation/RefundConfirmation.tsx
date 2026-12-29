import { Alert } from "@mui/material";
import { useUnit } from "effector-react";

import { paymentRefundsModel, refundDay } from "../../../models";
import { formatPaymentMoney } from "../../PaymentDistribution";

type Props = { location: "lesson" | "history" | "receipt"; id: string };

export const RefundConfirmation = ({ location, id }: Props) => {
  const confirmation = useUnit(paymentRefundsModel.$confirmation);
  const close = useUnit(paymentRefundsModel.confirmationClosed);
  if (!confirmation || confirmation.location !== location || confirmation.id !== id) return null;
  const { amount, date, lessonAmount } = confirmation;
  return (
    <Alert
      severity="success"
      onClick={(event) => event.stopPropagation()}
      onClose={close}
      closeText="Закрыть подтверждение возврата"
    >
      Записан возврат {formatPaymentMoney(amount)} от {refundDay(date)}
      {lessonAmount !== undefined &&
        lessonAmount !== amount &&
        `, за этот урок ${formatPaymentMoney(lessonAmount)}`}
    </Alert>
  );
};
