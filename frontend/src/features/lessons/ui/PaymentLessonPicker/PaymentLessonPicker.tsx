import { type FC, useId } from "react";

import { Alert, Button, CircularProgress, Tab, Typography } from "@mui/material";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import { ruRU } from "@mui/x-date-pickers/locales";
import { useUnit } from "effector-react";

import { LessonPickerLayout as Styled, toDateKey } from "@shared";
import type { PaymentCandidate, PaymentCandidateMode } from "@shared";

import { PaymentLessonOption } from "./PaymentLessonOption";
import { paymentCandidatesModel } from "../../models";
import { toPaymentLesson } from "../../models/paymentPresentation.helpers";
import { formatPaymentMoney } from "../PaymentDistribution";

type PaymentLessonPickerProps = {
  studentName: string;
  currentLesson?: PaymentCandidate;
  referenceDate: string;
  selectedIds: string[];
  unavailableIds?: string[];
  selectedLabel: string;
  selectedTotal: number;
  onToggle: (lesson: PaymentCandidate) => void;
};

export const PaymentLessonPicker: FC<PaymentLessonPickerProps> = ({
  studentName,
  currentLesson,
  referenceDate,
  selectedIds,
  unavailableIds = [],
  selectedLabel,
  selectedTotal,
  onToggle,
}) => {
  const id = useId();
  const mode = useUnit(paymentCandidatesModel.$candidateMode);
  const month = useUnit(paymentCandidatesModel.$candidateMonth);
  const page = useUnit(paymentCandidatesModel.$candidatePage);
  const error = useUnit(paymentCandidatesModel.$candidateError);
  const loadingMore = useUnit(paymentCandidatesModel.loadMoreCandidatesFx.pending);
  const actions = useUnit({
    modeChanged: paymentCandidatesModel.candidateModeChanged,
    monthChanged: paymentCandidatesModel.candidateMonthChanged,
    loadMore: paymentCandidatesModel.candidateLoadMoreRequested,
    retry: paymentCandidatesModel.candidatesRetryRequested,
  });
  const currentYear = toDateKey(referenceDate).slice(0, 4);

  return (
    <Styled.Step>
      <Typography variant="body2">
        <strong>{studentName}</strong> · Выберите уроки, за которые пришёл перевод.
      </Typography>
      <Styled.Container role="group" aria-label="Уроки для оплаты">
        {currentLesson && (
          <Styled.Current role="group" aria-label="Текущий урок">
            <PaymentLessonOption lesson={toPaymentLesson(currentLesson)} current checked />
          </Styled.Current>
        )}
        <Styled.Navigation
          value={mode}
          onChange={(_event, next: PaymentCandidateMode) => actions.modeChanged(next)}
          aria-label="Период уроков"
          variant="fullWidth"
        >
          <Tab
            id={`${id}-before`}
            aria-controls={`${id}-before-panel`}
            value="before"
            label={currentLesson ? "Раньше" : "Прошедшие"}
          />
          <Tab
            id={`${id}-after`}
            aria-controls={`${id}-after-panel`}
            value="after"
            label={currentLesson ? "Позже" : "Предстоящие"}
          />
          <Tab
            id={`${id}-month`}
            aria-controls={`${id}-month-panel`}
            value="month"
            label="По месяцу"
          />
        </Styled.Navigation>

        <Styled.Panel role="tabpanel" id={`${id}-${mode}-panel`} aria-labelledby={`${id}-${mode}`}>
          {mode === "month" && (
            <DatePicker
              views={["year", "month"]}
              openTo="month"
              format="LLLL yyyy"
              label="Месяц"
              defaultValue={month ? new Date(`${month}-01T00:00:00`) : null}
              localeText={ruRU.components.MuiLocalizationProvider.defaultProps.localeText}
              onAccept={(date) => {
                if (date && toDateKey(date)) actions.monthChanged(toDateKey(date).slice(0, 7));
              }}
              slotProps={{ textField: { size: "small", fullWidth: true } }}
            />
          )}
          {page && page.lessons.length > 0 && (
            <Styled.List
              key={mode === "month" ? month : mode}
              role="group"
              aria-label="Доступные уроки"
            >
              {page.lessons.map((lesson) => (
                <PaymentLessonOption
                  key={lesson.id}
                  lesson={toPaymentLesson(lesson)}
                  checked={selectedIds.includes(lesson.id)}
                  unavailable={unavailableIds.includes(lesson.id)}
                  showYear={toDateKey(lesson.startTime).slice(0, 4) !== currentYear}
                  onToggle={() => onToggle(lesson)}
                />
              ))}
            </Styled.List>
          )}
          {!error && page && page.total === 0 && (
            <Styled.Empty variant="body2">За этот период нет неоплаченных уроков.</Styled.Empty>
          )}
          {page && page.total > 10 && (
            <Styled.Pagination>
              <Typography variant="caption" color="text.secondary" aria-live="polite">
                Показано {page.lessons.length} из {page.total}
              </Typography>
              {page.nextCursor && !error && (
                <Styled.ShowMore
                  onClick={actions.loadMore}
                  disabled={loadingMore}
                  aria-busy={loadingMore}
                  startIcon={loadingMore ? <CircularProgress size={16} /> : undefined}
                >
                  Показать ещё
                </Styled.ShowMore>
              )}
            </Styled.Pagination>
          )}
          {error && (
            <Alert severity="error" action={<Button onClick={actions.retry}>Повторить</Button>}>
              {error}
            </Alert>
          )}
        </Styled.Panel>
      </Styled.Container>
      <Typography variant="body2" aria-live="polite">
        Выбрано {selectedLabel} · <strong>{formatPaymentMoney(selectedTotal)}</strong>
      </Typography>
    </Styled.Step>
  );
};
