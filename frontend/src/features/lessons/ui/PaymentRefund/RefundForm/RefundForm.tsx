import { useId } from "react";

import {
  Alert,
  Box,
  DialogTitle,
  Divider,
  InputAdornment,
  TextField,
  Typography,
} from "@mui/material";
import { ruRU } from "@mui/x-date-pickers/locales";

import { PaymentDialogLayout, toDateKey } from "@shared";

import { RefundAllocation } from "./RefundAllocation";
import { useRefundDraft } from "./RefundForm.hooks";
import * as Styled from "./RefundForm.styled";
import { refundDay } from "../../../models";
import { PaymentDateField } from "../../PaymentDateField";
import { formatPaymentMoney } from "../../PaymentDistribution";
import * as Layout from "../PaymentRefund.styled";

export const RefundForm = () => {
  const titleId = useId();
  const draft = useRefundDraft();
  if (!draft) return null;
  const { activePart, available, returned, amount, total, overLimit, payment, pending } = draft;
  const grouped = payment.parts.length > 1;
  const onClose = () => {
    if (!pending) draft.close();
  };
  return (
    <Layout.Window
      open
      fullWidth
      onClose={onClose}
      aria-labelledby={titleId}
      onClick={(event) => event.stopPropagation()}
    >
      <DialogTitle id={titleId}>Возврат</DialogTitle>
      <PaymentDialogLayout.Body>
        <Box>
          <Typography variant="body1">
            <strong>{payment.student}</strong>
          </Typography>
          {activePart && (
            <Layout.Label variant="body2">
              Урок · {activePart.title}
              {activePart.deleted && " · Урок удалён"}
            </Layout.Label>
          )}
        </Box>
        <Layout.Panel>
          <Layout.Row>
            <span>Оплата · {refundDay(payment.paidOn)}</span>
            <strong>{formatPaymentMoney(payment.amount)}</strong>
          </Layout.Row>
          {payment.dateMissing && (
            <Layout.Label variant="caption">
              Дата оплаты не указана. Показан день из истории.
            </Layout.Label>
          )}
          {grouped && activePart && (
            <Layout.Row>
              <span>За этот урок</span>
              <strong>{formatPaymentMoney(activePart.received)}</strong>
            </Layout.Row>
          )}
          <Layout.Row>
            <span>Уже возвращено</span>
            <span>{formatPaymentMoney(returned)}</span>
          </Layout.Row>
          <Divider />
          <Layout.Row>
            <strong>Можно вернуть</strong>
            <strong>{formatPaymentMoney(available)}</strong>
          </Layout.Row>
        </Layout.Panel>
        {draft.error && <Alert severity="warning">{draft.error}</Alert>}
        <Styled.Fields>
          <PaymentDateField
            key={`${payment.kind}:${payment.id}:${payment.revision}`}
            label="Дата возврата"
            localeText={ruRU.components.MuiLocalizationProvider.defaultProps.localeText}
            date={draft.day}
            disabled={pending}
            disableFuture
            minDate={new Date(`${payment.paidOn}T00:00:00`)}
            onChange={draft.setDay}
            helperText={
              payment.paidOn > toDateKey(new Date())
                ? "Сначала уточните дату оплаты"
                : draft.invalidDay
                  ? `С ${refundDay(payment.paidOn)} по сегодня`
                  : undefined
            }
          />
          <TextField
            size="small"
            label="Сумма возврата"
            value={amount}
            disabled={pending}
            onChange={(event) => draft.setAmount(event.target.value)}
            slotProps={{
              htmlInput: { inputMode: "decimal" },
              input: { endAdornment: <InputAdornment position="end">₽</InputAdornment> },
            }}
            error={overLimit || !total}
            helperText={
              overLimit
                ? `Максимум ${formatPaymentMoney(available)}`
                : !total
                  ? "Укажите сумму от 0,01 ₽ с точностью до копейки"
                  : undefined
            }
          />
        </Styled.Fields>
        {grouped &&
          (activePart ? (
            <Layout.DialogButton variant="outlined" onClick={draft.openAllocation}>
              Распределить по урокам
            </Layout.DialogButton>
          ) : (
            <RefundAllocation {...draft.allocation} />
          ))}
        <Layout.Label variant="body2">
          Укажите сумму, которую уже вернули ученику. Приложение не переводит деньги.
        </Layout.Label>
      </PaymentDialogLayout.Body>
      <PaymentDialogLayout.Actions>
        <Layout.DialogButton disabled={pending} onClick={onClose}>
          Отмена
        </Layout.DialogButton>
        <Layout.DialogButton
          variant="contained"
          disabled={draft.invalid || pending}
          onClick={() => draft.save(crypto.randomUUID())}
        >
          Сохранить
        </Layout.DialogButton>
      </PaymentDialogLayout.Actions>
    </Layout.Window>
  );
};
