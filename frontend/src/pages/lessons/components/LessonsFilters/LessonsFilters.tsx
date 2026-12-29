import { useId, type FC } from "react";

import ClearIcon from "@mui/icons-material/Clear";
import {
  FormControlLabel,
  Switch,
  Chip,
  Tooltip,
  Typography,
  Divider,
  useMediaQuery,
} from "@mui/material";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import { useUnit } from "effector-react";

import { lessonsModel } from "@features";
import { InfoTooltip } from "@shared";

import { COARSE_POINTER_QUERY, PAYMENT_DATE_PRESETS } from "./LessonsFilters.constants";
import * as Styled from "./LessonsFilters.styled";

export const LessonsFilters: FC = () => {
  const onlyUnpaid = useUnit(lessonsModel.$onlyUnpaid);
  const onlyWithoutHomework = useUnit(lessonsModel.$onlyWithoutHomework);
  const paymentDateFrom = useUnit(lessonsModel.$paymentDateFrom);
  const paymentDateTo = useUnit(lessonsModel.$paymentDateTo);
  const paymentDatePreset = useUnit(lessonsModel.$paymentDatePreset);
  const hasCoarsePointer = useMediaQuery(COARSE_POINTER_QUERY);
  const paymentLabelId = useId();

  const actions = useUnit({
    setOnlyUnpaid: lessonsModel.setOnlyUnpaid,
    setOnlyWithoutHomework: lessonsModel.setOnlyWithoutHomework,
    setPaymentDateFrom: lessonsModel.setPaymentDateFrom,
    setPaymentDateTo: lessonsModel.setPaymentDateTo,
    setPaymentDatePreset: lessonsModel.setPaymentDatePreset,
    resetPaymentDateFilter: lessonsModel.resetPaymentDateFilter,
  });

  const isPaymentDateActive = paymentDateFrom !== null || paymentDateTo !== null;
  const isDateRangeInvalid =
    paymentDateFrom !== null && paymentDateTo !== null && paymentDateFrom > paymentDateTo;
  const resetButton = (
    <Styled.ResetButton
      $hidden={!isPaymentDateActive}
      aria-label="Сбросить"
      onClick={() => actions.resetPaymentDateFilter()}
      size="small"
    >
      <ClearIcon fontSize="small" />
    </Styled.ResetButton>
  );
  const resetControl = isPaymentDateActive ? (
    <Tooltip title="Сбросить">{resetButton}</Tooltip>
  ) : (
    resetButton
  );

  return (
    <Styled.Container>
      <Styled.Row>
        <Styled.SwitchWithInfo>
          <FormControlLabel
            control={
              <Switch
                checked={onlyUnpaid}
                onChange={(e) => actions.setOnlyUnpaid(e.target.checked)}
                slotProps={{ input: { role: "switch" } }}
                size="small"
              />
            }
            label="Только неоплаченные"
          />
          <InfoTooltip
            ariaLabel="Как работает фильтр «Только неоплаченные»"
            title="Уроки с положительной стоимостью, за которые зачтено меньше стоимости. Включает частично оплаченные уроки и уроки с возвратами."
          />
        </Styled.SwitchWithInfo>

        <FormControlLabel
          control={
            <Switch
              checked={onlyWithoutHomework}
              onChange={(e) => actions.setOnlyWithoutHomework(e.target.checked)}
              size="small"
            />
          }
          label="Только без Д/З"
        />
      </Styled.Row>

      <Divider />

      <Styled.Row role="group" aria-labelledby={paymentLabelId}>
        <Styled.PaymentPresets>
          <Typography
            id={paymentLabelId}
            variant="body2"
            color="text.secondary"
            whiteSpace="nowrap"
          >
            Оплата:
          </Typography>

          {PAYMENT_DATE_PRESETS.map(({ value, label }) => (
            <Chip
              key={value}
              label={label}
              color={paymentDatePreset === value ? "primary" : "default"}
              variant={paymentDatePreset === value ? "filled" : "outlined"}
              onClick={() => actions.setPaymentDatePreset(value)}
              disabled={onlyUnpaid}
              size="small"
            />
          ))}
        </Styled.PaymentPresets>

        {hasCoarsePointer && resetControl}

        <Styled.DatePickers>
          <Styled.DatePickerBox>
            <DatePicker
              label="С"
              value={paymentDateFrom}
              onChange={(date) => actions.setPaymentDateFrom(date)}
              disabled={onlyUnpaid}
              slotProps={{
                textField: {
                  size: "small",
                  fullWidth: true,
                  error: isDateRangeInvalid,
                },
              }}
            />
          </Styled.DatePickerBox>

          <Styled.DatePickerBox>
            <DatePicker
              label="По"
              value={paymentDateTo}
              onChange={(date) => actions.setPaymentDateTo(date)}
              disabled={onlyUnpaid}
              slotProps={{
                textField: {
                  size: "small",
                  fullWidth: true,
                  error: isDateRangeInvalid,
                },
              }}
            />
          </Styled.DatePickerBox>
        </Styled.DatePickers>

        {!hasCoarsePointer && isPaymentDateActive && resetControl}
      </Styled.Row>

      {isDateRangeInvalid && (
        <Typography variant="caption" color="error">
          Дата начала не может быть позже даты окончания
        </Typography>
      )}
    </Styled.Container>
  );
};
