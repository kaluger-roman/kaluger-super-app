import type { FC } from "react";

import { Add } from "@mui/icons-material";
import { Button, Stack, Typography } from "@mui/material";
import { useUnit } from "effector-react";

import { formatDate } from "@shared";
import type { Lesson } from "@shared";

import { PaymentLessonAllocationRow } from "./PaymentLessonAllocationRow";
import * as Styled from "./PaymentLessonDetails.styled";
import {
  canRecordLessonReceipt,
  hasLinkedPayment,
  lessonBalance,
  paymentReceiptsModel,
  paymentWizardModel,
} from "../../models";
import type { EditorPaymentTerms } from "../../models";
import { formatPaymentMoney } from "../PaymentDistribution";

type PaymentLessonDetailsProps = {
  lesson: Lesson;
  canAddPayment?: boolean;
  deferReceipt?: boolean;
  canRefund?: boolean;
  newPaymentTaxExempt?: boolean;
  editorTerms?: EditorPaymentTerms;
};

export const PaymentLessonDetails: FC<PaymentLessonDetailsProps> = ({
  lesson,
  canAddPayment = true,
  deferReceipt = false,
  canRefund = false,
  newPaymentTaxExempt,
  editorTerms,
}) => {
  const actions = useUnit({
    openReceipt: paymentReceiptsModel.receiptDialogOpened,
    openPayment: paymentWizardModel.lessonPaymentOpened,
  });
  const { retained, remaining } = lessonBalance(lesson);
  const { paymentReceiptId, paymentDate } = lesson;
  const linked = hasLinkedPayment(lesson);
  const allocations = lesson.paymentAllocations ?? [];
  const isPartial = lesson.isPaid && remaining > 0;
  if (!linked && !isPartial) return null;

  return (
    <Styled.Payment>
      {linked && (
        <>
          <Typography variant="subtitle2">
            {allocations.length > 1 ? "Поступления" : "Оплачено"}
          </Typography>
          <Styled.AmountRow>
            <Typography variant="body2">Зачтено за урок</Typography>
            <Styled.Value variant="body2">{formatPaymentMoney(retained)}</Styled.Value>
          </Styled.AmountRow>
        </>
      )}
      <Styled.AmountRow>
        <Typography variant="body2">Остаток к оплате</Typography>
        <Styled.Value variant="body2">{formatPaymentMoney(remaining)}</Styled.Value>
      </Styled.AmountRow>
      {isPartial && !deferReceipt && (
        <Typography variant="caption" color="text.secondary">
          {lesson.paymentRemainderExpected ? "Ожидается доплата" : "Доплата не ожидается"}
        </Typography>
      )}
      {allocations.length > 0 ? (
        <Styled.Allocations aria-label="Поступления по уроку">
          {allocations.map((allocation) => (
            <PaymentLessonAllocationRow
              key={allocation.allocationId}
              lessonId={lesson.id}
              allocation={allocation}
              multiple={allocations.length > 1}
              canRefund={canRefund && allocations.length > 1}
            />
          ))}
        </Styled.Allocations>
      ) : (
        paymentReceiptId && (
          <Stack gap={0.75}>
            {paymentDate && (
              <Styled.AmountRow>
                <Typography variant="body2">Дата получения</Typography>
                <Styled.Value variant="body2">{formatDate(paymentDate)}</Styled.Value>
              </Styled.AmountRow>
            )}
            <Button
              variant="outlined"
              size="small"
              onClick={() => actions.openReceipt(paymentReceiptId)}
            >
              Открыть поступление
            </Button>
          </Stack>
        )
      )}
      {isPartial && canAddPayment && canRecordLessonReceipt(lesson) && (
        <Button
          variant="outlined"
          size="small"
          startIcon={<Add />}
          onClick={() =>
            actions.openPayment({
              kind: "lesson",
              lesson: { ...lesson, isTaxExempt: newPaymentTaxExempt ?? lesson.isTaxExempt },
              groupStudentId: lesson.studentId,
              deferReceipt,
              editorTerms,
            })
          }
        >
          Добавить оплату
        </Button>
      )}
    </Styled.Payment>
  );
};
