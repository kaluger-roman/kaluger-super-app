import { RemoveCircleOutline } from "@mui/icons-material";
import {
  Box,
  Checkbox,
  IconButton,
  InputAdornment,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";

import { STUDENT_TAX_RULE_LABELS } from "@shared";

import { isValidPaymentShare, resolvePaymentTaxOverride } from "../../../models";
import type { PaymentAllocation } from "../../../models";
import { formatPaymentLessonTime } from "../PaymentDistribution.helpers";
import * as Styled from "../PaymentDistribution.styled";

type Props = {
  allocation: PaymentAllocation;
  allowZero: boolean;
  allowTaxChange: boolean;
  canRemove: boolean;
  onChange: (allocation: PaymentAllocation) => void;
  onRemove: () => void;
};

export const PaymentAllocationRow = ({
  allocation,
  allowZero,
  allowTaxChange,
  canRemove,
  onChange,
  onRemove,
}: Props) => {
  const { lesson, amount, taxOverride } = allocation;
  const time = formatPaymentLessonTime(lesson);
  return (
    <Styled.AllocationRow>
      <Box>
        <Styled.LessonTitle variant="body2">{lesson.subject}</Styled.LessonTitle>
        <Typography variant="caption" color="text.secondary">
          {time}
        </Typography>
        {allowTaxChange ? (
          <Styled.TaxChoice
            control={
              <Checkbox
                size="small"
                checked={taxOverride ?? lesson.taxMode === "withoutTax"}
                slotProps={{ input: { "aria-label": `Без налога за ${time}` } }}
                onChange={(event) =>
                  onChange({
                    ...allocation,
                    taxOverride: resolvePaymentTaxOverride(
                      event.target.checked,
                      lesson.taxMode === "withoutTax"
                    ),
                  })
                }
              />
            }
            label="Без налога"
          />
        ) : (
          lesson.taxMode && (
            <Typography display="block" variant="caption" color="text.secondary">
              {STUDENT_TAX_RULE_LABELS[lesson.taxMode]}
            </Typography>
          )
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
          onChange({ ...allocation, amount: event.target.value, amountEdited: true })
        }
        slotProps={{
          htmlInput: { inputMode: "decimal", "aria-label": `Зачтено за ${time}` },
          input: { endAdornment: <InputAdornment position="end">₽</InputAdornment> },
        }}
      />
      {canRemove && (
        <Tooltip title="Исключить урок">
          <IconButton size="small" aria-label={`Исключить урок ${time}`} onClick={onRemove}>
            <RemoveCircleOutline fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
    </Styled.AllocationRow>
  );
};
