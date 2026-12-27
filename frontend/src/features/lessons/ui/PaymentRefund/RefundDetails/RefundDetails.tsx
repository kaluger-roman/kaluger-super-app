import { useId } from "react";

import { ChevronRight } from "@mui/icons-material";
import { Alert, DialogTitle, Typography } from "@mui/material";
import { useUnit } from "effector-react";

import { PaymentDialogLayout } from "@shared";

import { RefundBreakdown } from "./RefundBreakdown";
import { paymentRefundsModel, refundDetailsModel, refundDay } from "../../../models";
import { formatPaymentMoney } from "../../PaymentDistribution";
import * as Styled from "../PaymentRefund.styled";

export const RefundDetails = () => {
  const titleId = useId();
  const payment = useUnit(paymentRefundsModel.$source);
  const target = useUnit(paymentRefundsModel.$target);
  const error = useUnit(paymentRefundsModel.$error);
  const view = useUnit(refundDetailsModel.$stage);
  const selected = useUnit(refundDetailsModel.$selected);
  const available = useUnit(refundDetailsModel.$available);
  const pending = useUnit(refundDetailsModel.voidRefundFx.pending);
  const { setView, setSelected, close, exclude, openReceipt } = useUnit({
    setView: refundDetailsModel.stageChanged,
    setSelected: refundDetailsModel.recordSelected,
    close: paymentRefundsModel.refundClosed,
    exclude: refundDetailsModel.exclusionConfirmed,
    openReceipt: paymentRefundsModel.receiptDetailsRequested,
  });
  const blocked = target?.location === "blocked";
  const onClose = () => {
    if (!pending) close();
  };
  const source = view === "payment";
  if (!payment || (!source && !selected)) return null;
  const title = {
    refund: "Детали возврата",
    payment: "Исходное поступление",
    confirm: "Исключить возврат?",
    done: "Возврат исключён",
  }[view];
  const excluded = view === "done";
  const confirm = view === "confirm";
  return (
    <Styled.Window
      open
      onClose={onClose}
      aria-labelledby={titleId}
      onClick={(e) => e.stopPropagation()}
    >
      <DialogTitle id={titleId}>{title}</DialogTitle>
      <PaymentDialogLayout.Body>
        <Typography variant="body1">
          <strong>{payment.student}</strong>
        </Typography>
        {error && <Alert severity="warning">{error}</Alert>}
        {blocked && source && (
          <Alert severity="warning">
            Снять отметку об оплате нельзя. С оплатой связан возврат.
          </Alert>
        )}
        {excluded && selected ? (
          <Alert severity="success">
            Из истории исключён возврат {formatPaymentMoney(selected.amount)} от{" "}
            {refundDay(selected.date)}.
          </Alert>
        ) : (
          !source && selected && <RefundBreakdown selected={selected} />
        )}
        <Styled.Panel>
          <Styled.Row>
            <span>Оплата · {refundDay(payment.paidOn)}</span>
            <strong>{formatPaymentMoney(payment.amount)}</strong>
          </Styled.Row>
          {source &&
            payment.records.map((record) => (
              <Styled.DialogAction
                key={record.id}
                endIcon={<ChevronRight />}
                onClick={() => setSelected(record.id)}
              >
                Возврат · {refundDay(record.date)} · −{formatPaymentMoney(record.amount)}
              </Styled.DialogAction>
            ))}
          <Styled.Row>
            <span>{confirm ? "Остаток после исключения" : "Можно вернуть"}</span>
            <strong>{formatPaymentMoney(available)}</strong>
          </Styled.Row>
        </Styled.Panel>
        {source && (
          <Styled.Label variant="body2">
            Пока есть возвраты, поступление нельзя объединить, разделить или исключить.
          </Styled.Label>
        )}
        {!source && !confirm && !excluded && (
          <Styled.DialogAction
            variant="outlined"
            endIcon={<ChevronRight />}
            onClick={() => setView("payment")}
          >
            Открыть исходное поступление
          </Styled.DialogAction>
        )}
        {confirm && (
          <Alert severity="warning">
            Исключайте только ошибочную запись. Оплата сохранится, а итоги отчётов и оценка налога
            пересчитаются.
          </Alert>
        )}
      </PaymentDialogLayout.Body>
      <PaymentDialogLayout.Actions>
        {confirm ? (
          <>
            <Styled.DialogButton disabled={pending} onClick={() => setView("refund")}>
              Назад
            </Styled.DialogButton>
            <Styled.DialogButton
              variant="contained"
              color="error"
              disabled={pending}
              onClick={() => exclude(crypto.randomUUID())}
            >
              Исключить возврат
            </Styled.DialogButton>
          </>
        ) : (
          <>
            <Styled.DialogButton onClick={onClose}>Закрыть</Styled.DialogButton>
            {blocked && source && (
              <Styled.DialogButton
                variant="outlined"
                disabled={pending}
                onClick={() => openReceipt(payment.id)}
              >
                Открыть поступление
              </Styled.DialogButton>
            )}
            {!source && !excluded && (
              <Styled.DialogButton color="error" onClick={() => setView("confirm")}>
                Исключить запись
              </Styled.DialogButton>
            )}
            {source && !blocked && selected && (
              <Styled.DialogButton onClick={() => setView("refund")}>
                К возврату
              </Styled.DialogButton>
            )}
          </>
        )}
      </PaymentDialogLayout.Actions>
    </Styled.Window>
  );
};
