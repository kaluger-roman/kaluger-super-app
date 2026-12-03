import type { FC } from "react";

import { Add } from "@mui/icons-material";
import { Button, Typography } from "@mui/material";

import type { PaymentCandidate } from "@shared";

import { toPaymentLesson } from "../../models/paymentPresentation.helpers";
import { formatPaymentLessonTime, formatPaymentMoney } from "../PaymentDistribution";
import { PaymentFields } from "../PaymentFields";

type Props = {
  lesson: PaymentCandidate;
  studentName: string;
  single: { date: string; amount: string };
  amountError: string | null;
  groupAvailable: boolean;
  onChange: (single: Props["single"]) => void;
  onAddLessons: () => void;
};

export const PaymentSingleStep: FC<Props> = ({
  lesson,
  studentName,
  single,
  amountError,
  groupAvailable,
  onChange,
  onAddLessons,
}) => {
  const paymentLesson = toPaymentLesson(lesson);
  return (
    <>
      <Typography variant="body2">
        <strong>{studentName}</strong> · {paymentLesson.subject}
        <br />
        {formatPaymentLessonTime(paymentLesson)} · {formatPaymentMoney(lesson.price)}
      </Typography>
      <PaymentFields
        paymentDate={single.date}
        receivedAmount={single.amount}
        receivedAmountError={amountError}
        onPaymentDateChange={(date) => onChange({ ...single, date })}
        onReceivedAmountChange={(amount) => onChange({ ...single, amount })}
      />
      {groupAvailable && (
        <Button variant="outlined" startIcon={<Add />} onClick={onAddLessons}>
          Добавить уроки
        </Button>
      )}
    </>
  );
};
