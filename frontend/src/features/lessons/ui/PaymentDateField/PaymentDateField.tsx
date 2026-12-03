import type { FC } from "react";

import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import { isValid } from "date-fns";

import { toDateKey } from "@shared";

type PaymentDateFieldProps = {
  label: string;
  date: string;
  onChange: (date: string) => void;
};

export const PaymentDateField: FC<PaymentDateFieldProps> = ({ label, date, onChange }) => (
  <DatePicker
    label={label}
    format="dd.MM.yyyy"
    // Keep incomplete sections in the picker while the receipt draft waits for a valid date.
    defaultValue={date ? new Date(`${date}T00:00:00`) : null}
    onChange={(value, { validationError }) => {
      const day = value && isValid(value) && validationError === null ? toDateKey(value) : "";
      if (day !== date) onChange(day);
    }}
    slotProps={{ textField: { size: "small", fullWidth: true } }}
  />
);
