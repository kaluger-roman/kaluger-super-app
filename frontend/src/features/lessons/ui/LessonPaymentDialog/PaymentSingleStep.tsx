import type { FC } from "react";

import { Add } from "@mui/icons-material";
import { Button, Typography } from "@mui/material";
import { useUnit } from "effector-react";

import type { PaymentCandidate } from "@shared";

import { lessonsModel, paymentWizardModel } from "../../models";
import { toPaymentLesson } from "../../models/paymentPresentation.helpers";
import { needsPaymentAnchorRefresh } from "../../models/paymentWizard.helpers";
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
  const { entry, refreshingLesson } = useUnit({
    entry: paymentWizardModel.$entry,
    refreshingLesson: lessonsModel.refreshPaidLessonFx.pending,
  });
  const needsLessonRefresh = entry?.kind === "lesson" && needsPaymentAnchorRefresh(entry.lesson);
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
      {(groupAvailable || needsLessonRefresh) && (
        <Button
          variant="outlined"
          startIcon={<Add />}
          onClick={onAddLessons}
          disabled={needsLessonRefresh && refreshingLesson}
        >
          {needsLessonRefresh && !refreshingLesson ? "Повторить загрузку" : "Добавить уроки"}
        </Button>
      )}
    </>
  );
};
