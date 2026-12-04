import { useId } from "react";

import { Checkbox, Tab, Typography } from "@mui/material";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import { ruRU } from "@mui/x-date-pickers/locales";

import { LessonPickerLayout as PickerLayout, toDateKey } from "@shared";

import { LESSON_TAX_APPLY_TABS } from "./LessonTaxApplyList.constants";
import * as Styled from "./LessonTaxApplyList.styled";
import type { LessonTaxApplyListProps, LessonTaxApplyMode } from "./LessonTaxApplyList.types";
import { LessonTaxApplyRow } from "./LessonTaxApplyRow";

export const LessonTaxApplyList = ({
  mode,
  month,
  entries,
  selectedIds,
  shown,
  targetMode,
  disabled,
  onModeChange,
  onMonthChange,
  onLessonToggle,
  onGroupToggle,
  onShowMore,
}: LessonTaxApplyListProps) => {
  const id = useId();
  const available = entries.filter((entry) => entry.canSelect);
  const selectedInGroup = available.filter(({ id: lessonId }) => selectedIds.has(lessonId)).length;
  const allSelected = available.length > 0 && selectedInGroup === available.length;
  const partlySelected = selectedInGroup > 0 && !allSelected;
  const visibleEntries = entries.slice(0, shown);

  return (
    <PickerLayout.Container role="group" aria-label="Уроки для применения правила">
      <PickerLayout.Navigation
        value={mode}
        onChange={(_event, next: LessonTaxApplyMode) => onModeChange(next)}
        aria-label="Период уроков"
        variant="fullWidth"
      >
        {Object.entries(LESSON_TAX_APPLY_TABS).map(([key, label]) => (
          <Tab
            key={key}
            id={`${id}-${key}`}
            aria-controls={`${id}-panel`}
            value={key}
            label={label}
            disabled={disabled}
          />
        ))}
      </PickerLayout.Navigation>
      <PickerLayout.Panel role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${mode}`}>
        {mode === "month" && (
          <DatePicker
            views={["year", "month"]}
            openTo="month"
            format="LLLL yyyy"
            label="Месяц"
            disabled={disabled}
            defaultValue={new Date(`${month}-01T00:00:00`)}
            localeText={ruRU.components.MuiLocalizationProvider.defaultProps.localeText}
            onAccept={(date) => {
              if (date && toDateKey(date)) onMonthChange(toDateKey(date).slice(0, 7));
            }}
            slotProps={{ textField: { size: "small", fullWidth: true } }}
          />
        )}

        {entries.length === 0 ? (
          <PickerLayout.Empty variant="body2">За этот период нет уроков.</PickerLayout.Empty>
        ) : (
          <>
            <Styled.Group>
              <PickerLayout.Choice
                control={
                  <Checkbox
                    checked={allSelected}
                    indeterminate={partlySelected}
                    disabled={disabled || available.length === 0}
                    slotProps={{
                      input: {
                        "aria-checked": partlySelected ? "mixed" : undefined,
                      },
                    }}
                  />
                }
                onChange={(_, selected) => onGroupToggle(selected)}
                label={mode === "month" ? "Все за месяц" : "Все даты"}
              />
              <Typography variant="caption" color="text.secondary" aria-live="polite">
                Доступно для выбора · {available.length}
              </Typography>
            </Styled.Group>
            <PickerLayout.List
              key={mode === "month" ? month : mode}
              role="group"
              aria-label="Уроки"
            >
              {visibleEntries.map((entry) => (
                <LessonTaxApplyRow
                  key={entry.id}
                  entry={entry}
                  targetMode={targetMode}
                  disabled={disabled}
                  checked={selectedIds.has(entry.id)}
                  onToggle={onLessonToggle}
                />
              ))}
            </PickerLayout.List>
          </>
        )}

        {entries.length > 10 && (
          <PickerLayout.Pagination>
            <Typography variant="caption" color="text.secondary" aria-live="polite">
              Показано {visibleEntries.length} из {entries.length}
            </Typography>
            {visibleEntries.length < entries.length && (
              <PickerLayout.ShowMore onClick={onShowMore} disabled={disabled}>
                Показать ещё
              </PickerLayout.ShowMore>
            )}
          </PickerLayout.Pagination>
        )}
      </PickerLayout.Panel>
    </PickerLayout.Container>
  );
};
