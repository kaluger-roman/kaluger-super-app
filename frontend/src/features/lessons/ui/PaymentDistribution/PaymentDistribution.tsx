import type { FC } from "react";

import { RemoveCircleOutline } from "@mui/icons-material";
import {
  Alert,
  Box,
  IconButton,
  InputAdornment,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";

import { STUDENT_TAX_RULE_LABELS } from "@shared";

import { formatPaymentLessonTime, formatPaymentMoney } from "./PaymentDistribution.helpers";
import * as Styled from "./PaymentDistribution.styled";
import {
  getPaymentDistributionBalance,
  isValidPaymentShare,
} from "../../models/paymentAmounts.helpers";
import type { PaymentDraft } from "../../models/paymentDistribution.types";
import { PaymentDateField } from "../PaymentDateField";

type PaymentDistributionProps = {
  draft: PaymentDraft;
  onChange: (draft: PaymentDraft) => void;
  canRemoveLesson?: boolean;
  allowZero?: boolean;
  lockedLessonId?: string;
};

export const PaymentDistribution: FC<PaymentDistributionProps> = ({
  draft,
  onChange,
  canRemoveLesson = false,
  allowZero = false,
  lockedLessonId,
}) => {
  const { allocated, difference, hasInvalidAmount } = getPaymentDistributionBalance(
    draft,
    allowZero
  );
  const differenceLabel = difference > 0 ? "Осталось распределить" : "Доли превышают сумму на";

  return (
    <>
      <Styled.FieldPair>
        <PaymentDateField
          label="Дата получения"
          date={draft.date}
          onChange={(date) => onChange({ ...draft, date })}
        />
        <TextField
          size="small"
          label="Получено"
          value={draft.amount}
          onChange={(event) => onChange({ ...draft, amount: event.target.value })}
          slotProps={{
            htmlInput: { inputMode: "decimal" },
            input: { endAdornment: <InputAdornment position="end">₽</InputAdornment> },
          }}
        />
      </Styled.FieldPair>

      <Box>
        <Styled.AllocationHeading variant="subtitle2">
          Распределение по урокам
        </Styled.AllocationHeading>
        <Styled.AllocationList>
          {draft.allocations.map(({ lesson, amount }, index) => (
            <Styled.AllocationRow key={lesson.id}>
              <Box>
                <Styled.LessonTitle variant="body2">{lesson.subject}</Styled.LessonTitle>
                <Typography variant="caption" color="text.secondary">
                  {formatPaymentLessonTime(lesson)}
                </Typography>
                {lesson.taxMode && (
                  <Typography display="block" variant="caption" color="text.secondary">
                    {STUDENT_TAX_RULE_LABELS[lesson.taxMode]}
                  </Typography>
                )}
                {lesson.status === "Урок удалён" && (
                  <Typography display="block" variant="caption" color="text.secondary">
                    Урок удалён
                  </Typography>
                )}
              </Box>
              <TextField
                size="small"
                label="Зачтено"
                value={amount}
                error={Boolean(amount) && !isValidPaymentShare(amount, allowZero)}
                onChange={(event) =>
                  onChange({
                    ...draft,
                    allocations: draft.allocations.map((allocation, position) =>
                      position === index
                        ? { ...allocation, amount: event.target.value }
                        : allocation
                    ),
                  })
                }
                slotProps={{
                  htmlInput: {
                    inputMode: "decimal",
                    "aria-label": `Зачтено за ${formatPaymentLessonTime(lesson)}`,
                  },
                  input: { endAdornment: <InputAdornment position="end">₽</InputAdornment> },
                }}
              />
              {canRemoveLesson && lesson.id !== lockedLessonId && draft.allocations.length > 1 && (
                <Tooltip title="Исключить урок">
                  <IconButton
                    size="small"
                    aria-label={`Исключить урок ${formatPaymentLessonTime(lesson)}`}
                    onClick={() =>
                      onChange({
                        ...draft,
                        allocations: draft.allocations.filter(
                          (allocation) => allocation.lesson.id !== lesson.id
                        ),
                      })
                    }
                  >
                    <RemoveCircleOutline fontSize="small" />
                  </IconButton>
                </Tooltip>
              )}
            </Styled.AllocationRow>
          ))}
        </Styled.AllocationList>
      </Box>

      <Styled.AllocationBalance>
        <Typography variant="body2">Распределено по урокам</Typography>
        <Styled.AllocationAmount variant="subtitle1">
          {formatPaymentMoney(allocated / 100)}
        </Styled.AllocationAmount>
      </Styled.AllocationBalance>
      {hasInvalidAmount ? (
        <Alert severity="warning">
          {allowZero
            ? "Укажите суммы от 0 ₽ с точностью до копейки."
            : "Укажите положительные суммы с точностью до копейки."}
        </Alert>
      ) : difference === 0 ? (
        <Alert severity="success">Вся сумма распределена</Alert>
      ) : (
        <Alert severity="warning">
          {differenceLabel} <strong>{formatPaymentMoney(Math.abs(difference) / 100)}</strong>
        </Alert>
      )}
    </>
  );
};
