import type { FC } from "react";

import { Alert, Box, InputAdornment, TextField, Typography } from "@mui/material";

import { PaymentAllocationRow } from "./PaymentAllocationRow";
import { formatPaymentMoney } from "./PaymentDistribution.helpers";
import * as Styled from "./PaymentDistribution.styled";
import { getPaymentDistributionBalance } from "../../models";
import type { PaymentDraft } from "../../models";
import { PaymentDateField } from "../PaymentDateField";

type PaymentDistributionProps = {
  draft: PaymentDraft;
  onChange: (draft: PaymentDraft) => void;
  canRemoveLesson?: boolean;
  allowZero?: boolean;
  lockedLessonId?: string;
  allowTaxChange?: boolean;
};

export const PaymentDistribution: FC<PaymentDistributionProps> = ({
  draft,
  onChange,
  canRemoveLesson = false,
  allowZero = false,
  lockedLessonId,
  allowTaxChange = true,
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
          onChange={(event) =>
            onChange({ ...draft, amount: event.target.value, amountEdited: true })
          }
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
          {draft.allocations.map((allocation, index) => (
            <PaymentAllocationRow
              key={allocation.lesson.id}
              allocation={allocation}
              allowZero={allowZero}
              allowTaxChange={allowTaxChange}
              canRemove={
                canRemoveLesson &&
                allocation.lesson.id !== lockedLessonId &&
                draft.allocations.length > 1
              }
              onChange={(updated) =>
                onChange({
                  ...draft,
                  allocations: draft.allocations.map((current, position) =>
                    position === index ? updated : current
                  ),
                })
              }
              onRemove={() =>
                onChange({
                  ...draft,
                  allocations: draft.allocations.filter(
                    (current) => current.lesson.id !== allocation.lesson.id
                  ),
                })
              }
            />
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
