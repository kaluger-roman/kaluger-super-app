import { useMemo } from "react";
import type { FC } from "react";

import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import type { DatePickerProps } from "@mui/x-date-pickers/DatePicker";
import { isValid } from "date-fns";

import { toDateKey } from "@shared";

type PaymentDateFieldProps = Pick<
  DatePickerProps,
  "minDate" | "disableFuture" | "disabled" | "localeText"
> & {
  label: string;
  date: string;
  helperText?: string;
  onChange: (date: string) => void;
};

export const PaymentDateField: FC<PaymentDateFieldProps> = ({
  label,
  date,
  helperText,
  onChange,
  ...pickerProps
}) => {
  const defaultValue = useMemo(() => (date ? new Date(`${date}T00:00:00`) : null), [date]);
  return (
    <DatePicker
      {...pickerProps}
      label={label}
      format="dd.MM.yyyy"
      // Keep incomplete sections in the picker while the receipt draft waits for a valid date.
      defaultValue={defaultValue}
      onChange={(value, { validationError }) => {
        const day = value && isValid(value) && validationError === null ? toDateKey(value) : "";
        if (day !== date) onChange(day);
      }}
      slotProps={{ textField: { size: "small", fullWidth: true, helperText } }}
    />
  );
};
