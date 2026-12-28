import type { FC } from "react";

import { Add, CallMerge } from "@mui/icons-material";
import { Alert, Box, Button, Typography } from "@mui/material";
import { useUnit } from "effector-react";

import { paymentReceiptsModel } from "@features";

import {
  IncomeHistoryDay,
  IncomeHistoryEmpty,
  IncomeHistoryLoadMore,
  IncomeHistorySummary,
} from "./components";
import { formatAppliedPeriod } from "./IncomeHistory.helpers";
import * as Styled from "./IncomeHistory.styled";
import {
  formatPaymentsCount,
  incomeHistoryModel,
  incomeHistoryPaymentsModel,
  statisticsModel,
} from "../../model";
import { PaymentMergeDialog } from "../PaymentMergeDialog";

export const IncomeHistory: FC = () => {
  const history = useUnit(incomeHistoryModel.$incomeHistory);
  const error = useUnit(incomeHistoryModel.$incomeHistoryError);
  const isNextPageLoading = useUnit(incomeHistoryModel.$isNextPageLoading);
  const nextPageError = useUnit(incomeHistoryModel.$nextPageError);
  const appliedRange = useUnit(statisticsModel.$appliedRange);
  const selection = useUnit(incomeHistoryPaymentsModel.$mergeSelection);
  const actions = useUnit({
    loadMore: incomeHistoryModel.incomeHistoryNextPageRequested,
    record: paymentReceiptsModel.recordDialogOpened,
    startMerge: incomeHistoryPaymentsModel.mergeSelectionOpened,
    cancelMerge: incomeHistoryPaymentsModel.mergeSelectionCancelled,
    openMerge: incomeHistoryPaymentsModel.mergePreviewOpened,
  });

  const isEmpty =
    history !== null && history.summary.count === 0 && history.summary.refundCount === 0;

  return (
    <Styled.Section role="region" aria-label="История поступлений">
      {selection === null ? (
        <Styled.Header>
          <Typography variant="body2" color="text.secondary">
            {appliedRange
              ? `Оплаты и возвраты за ${formatAppliedPeriod(appliedRange)}`
              : "Оплаты и возвраты"}
          </Typography>
          <Styled.HeaderActions>
            <Button
              size="small"
              variant="outlined"
              startIcon={<Add />}
              onClick={() => actions.record()}
            >
              Записать поступление
            </Button>
            {!error && history && history.summary.count >= 2 && (
              <Styled.MergeAction
                size="small"
                variant="outlined"
                startIcon={<CallMerge />}
                onClick={() => actions.startMerge()}
              >
                Объединить оплаты
              </Styled.MergeAction>
            )}
          </Styled.HeaderActions>
        </Styled.Header>
      ) : (
        <Styled.SelectionBar>
          <Box>
            <Typography variant="body2">Выберите отдельные оплаты одного ученика</Typography>
            <Typography variant="body2" color="text.secondary" aria-live="polite">
              Выбрано <strong>{formatPaymentsCount(selection.length)}</strong>
            </Typography>
          </Box>
          <Styled.SelectionActions>
            <Button onClick={() => actions.cancelMerge()}>Отмена</Button>
            <Button
              variant="contained"
              disabled={selection.length < 2}
              onClick={() => actions.openMerge(crypto.randomUUID())}
            >
              К объединению
            </Button>
          </Styled.SelectionActions>
        </Styled.SelectionBar>
      )}

      {error && <Alert severity="error">{error}</Alert>}

      {!error && isEmpty && <IncomeHistoryEmpty />}

      {!error && history && !isEmpty && (
        <>
          {selection === null && <IncomeHistorySummary summary={history.summary} />}
          <Styled.DayList>
            {history.days.map((day) => (
              <IncomeHistoryDay key={day.date} day={day} />
            ))}
          </Styled.DayList>
          <IncomeHistoryLoadMore
            remainingCount={history.page.remainingCount}
            isLoading={isNextPageLoading}
            error={nextPageError}
            onLoadMore={() => actions.loadMore()}
          />
        </>
      )}
      <PaymentMergeDialog />
    </Styled.Section>
  );
};
