import { MenuItem, TextField } from "@mui/material";

import { LESSON_TAX_SOURCE_LABELS, STUDENT_TAX_RULE_LABELS } from "@shared";
import type { LessonTaxMode, LessonTaxSavedMode } from "@shared";

import type { LessonTaxFormChoice } from "./LessonTaxModeField.types";

type LessonTaxModeFieldProps = {
  value: LessonTaxFormChoice;
  inheritedMode: LessonTaxMode;
  saved?: LessonTaxSavedMode;
  hasStudent: boolean;
  isMobile: boolean;
  disabled: boolean;
  independentPayments?: boolean;
  onChange: (choice: LessonTaxFormChoice) => void;
};

export const LessonTaxModeField = ({
  value,
  inheritedMode,
  saved,
  hasStudent,
  isMobile,
  disabled,
  independentPayments = false,
  onChange,
}: LessonTaxModeFieldProps) => {
  const plannedMode = STUDENT_TAX_RULE_LABELS[inheritedMode];
  const hasManualChoice = value === "withTax" || value === "withoutTax";

  const savedChoice = value === "" ? saved : undefined;
  const savedSource =
    savedChoice?.source === "automatic"
      ? "Сохранено автоматически"
      : savedChoice && LESSON_TAX_SOURCE_LABELS[savedChoice.source];
  const modeHint =
    savedSource ??
    (hasManualChoice
      ? `${LESSON_TAX_SOURCE_LABELS.manual}.`
      : value === "inherited" && hasStudent && `Результат по настройке · ${plannedMode}`);
  const helperText = independentPayments
    ? [
        modeHint,
        "Для новых оплат. Налог по записанному поступлению можно изменить в его редакторе.",
      ]
        .filter(Boolean)
        .join(" ")
    : modeHint;

  return (
    <TextField
      select
      fullWidth
      disabled={disabled}
      label="Налоговый режим"
      size={isMobile ? "small" : "medium"}
      value={value}
      slotProps={{
        inputLabel: { shrink: true },
        select: {
          displayEmpty: true,
          renderValue: (selected) => {
            if (selected === "inherited") return LESSON_TAX_SOURCE_LABELS.automatic;
            if (selected === "withTax" || selected === "withoutTax") {
              return STUDENT_TAX_RULE_LABELS[selected];
            }
            return STUDENT_TAX_RULE_LABELS[savedChoice?.mode ?? "withTax"];
          },
        },
      }}
      onChange={(event) => onChange(event.target.value as LessonTaxFormChoice)}
      helperText={helperText}
    >
      {hasStudent && (
        <MenuItem value="inherited">
          {LESSON_TAX_SOURCE_LABELS.automatic} · {plannedMode}
        </MenuItem>
      )}
      <MenuItem value="withTax">{STUDENT_TAX_RULE_LABELS.withTax}</MenuItem>
      <MenuItem value="withoutTax">{STUDENT_TAX_RULE_LABELS.withoutTax}</MenuItem>
    </TextField>
  );
};
