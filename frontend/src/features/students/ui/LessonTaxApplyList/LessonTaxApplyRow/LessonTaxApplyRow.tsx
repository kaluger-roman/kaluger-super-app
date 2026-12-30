import { Checkbox, Typography } from "@mui/material";

import {
  formatCurrency,
  formatPaymentLessonTime,
  formatTime,
  LESSON_PICKER_STATUS_LABELS,
  LESSON_TAX_SOURCE_LABELS,
  LessonPickerLayout as PickerLayout,
  STUDENT_TAX_RULE_LABELS,
  SUBJECT_LABELS,
  toDateKey,
} from "@shared";
import type { LessonTaxMode } from "@shared";

import * as Styled from "../LessonTaxApplyList.styled";
import type { LessonTaxApplyCandidate } from "../LessonTaxApplyList.types";

type LessonTaxApplyRowProps = {
  entry: LessonTaxApplyCandidate;
  targetMode: LessonTaxMode;
  checked: boolean;
  disabled: boolean;
  onToggle: (id: string, checked: boolean) => void;
};

export const LessonTaxApplyRow = ({
  entry,
  targetMode,
  checked,
  disabled,
  onToggle,
}: LessonTaxApplyRowProps) => {
  const { tax, canSelect, payment, id } = entry;
  const date = formatPaymentLessonTime({
    date: toDateKey(entry.startTime),
    time: formatTime(entry.startTime),
  });
  const isPaid = payment.kind !== "unpaid";
  const paymentLabel =
    payment.kind === "receipts"
      ? "Несколько поступлений"
      : payment.kind === "receipt" && !payment.isStandalone
        ? "Доля общего перевода"
        : "Уже оплачен";
  const hasIndependentTax =
    (payment.kind === "receipt" && payment.taxIndependent) ||
    (payment.kind === "receipts" && payment.receipts.some((receipt) => receipt.taxIndependent));
  const reasons = [
    isPaid && "Уже оплачен",
    tax.source === "manual" && LESSON_TAX_SOURCE_LABELS.manual,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <PickerLayout.Row>
      <PickerLayout.Choice
        control={<Checkbox checked={checked} disabled={disabled || !canSelect} />}
        onChange={(_, selected) => onToggle(id, selected)}
        label={
          <Styled.RowDetails>
            <Typography component="span" variant="body2" fontWeight={600}>
              {SUBJECT_LABELS[entry.subject]}
            </Typography>
            <Typography component="span" variant="caption" color="text.secondary">
              {date} · {LESSON_PICKER_STATUS_LABELS[entry.status]}
            </Typography>
            <Styled.ModeChange variant="caption">
              {STUDENT_TAX_RULE_LABELS[tax.mode]} → {STUDENT_TAX_RULE_LABELS[targetMode]}
            </Styled.ModeChange>
            {reasons && <Styled.RowReason variant="caption">{reasons}</Styled.RowReason>}
            {hasIndependentTax && (
              <Styled.RowReason variant="caption">
                Отдельные налоговые отметки оплат сохранятся
              </Styled.RowReason>
            )}
            {tax.source === "legacy" && (
              <Styled.RowReason variant="caption">
                {LESSON_TAX_SOURCE_LABELS.legacy}
              </Styled.RowReason>
            )}
          </Styled.RowDetails>
        }
      />
      {isPaid && payment.receivedAmount != null && (
        <PickerLayout.Price variant="body2" title={paymentLabel}>
          {formatCurrency(payment.receivedAmount)}
        </PickerLayout.Price>
      )}
    </PickerLayout.Row>
  );
};
