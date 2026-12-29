import type { FC } from "react";

import { Add } from "@mui/icons-material";
import { Button, Checkbox, FormControlLabel, Typography } from "@mui/material";
import { useUnit } from "effector-react";

import type { PaymentCandidate } from "@shared";

import {
  lessonsModel,
  needsPaymentAnchorRefresh,
  paymentWizardModel,
  toPaymentLesson,
} from "../../models";
import type { SinglePaymentDraft } from "../../models";
import { formatPaymentLessonTime, formatPaymentMoney } from "../PaymentDistribution";
import { PaymentFields } from "../PaymentFields";

type Props = {
  lesson: PaymentCandidate;
  studentName: string;
  single: SinglePaymentDraft;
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
        {lesson.remainingAmount !== lesson.price && (
          <>
            <br />
            Остаток к оплате {formatPaymentMoney(lesson.remainingAmount)}
          </>
        )}
      </Typography>
      <PaymentFields
        paymentDate={single.date}
        receivedAmount={single.amount}
        receivedAmountError={amountError}
        onPaymentDateChange={(date) => onChange({ ...single, date })}
        onReceivedAmountChange={(amount) => onChange({ ...single, amount, amountEdited: true })}
      />
      {entry?.kind === "lesson" && entry.receiptAvailable !== false && (
        <FormControlLabel
          control={
            <Checkbox
              checked={single.taxOverride ?? lesson.isTaxExempt}
              onChange={(event) =>
                onChange({
                  ...single,
                  taxOverride:
                    event.target.checked === lesson.isTaxExempt ? undefined : event.target.checked,
                })
              }
            />
          }
          label="Без налога"
        />
      )}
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
