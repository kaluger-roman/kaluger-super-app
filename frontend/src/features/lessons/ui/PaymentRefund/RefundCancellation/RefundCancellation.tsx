import { useId } from "react";

import {
  Alert,
  Box,
  DialogTitle,
  FormControlLabel,
  Radio,
  RadioGroup,
  Typography,
} from "@mui/material";
import { useUnit } from "effector-react";

import { lessonModel } from "@entities";
import { formatDate, formatTime, getLessonDisplayName, PaymentDialogLayout } from "@shared";

import { lessonCancellationModel as cancellation, lessonTitle } from "../../../models";
import { formatPaymentMoney } from "../../PaymentDistribution";
import * as Styled from "../PaymentRefund.styled";

export const RefundCancellation = () => {
  const titleId = useId();
  const lesson = useUnit(cancellation.$cancellingLesson);
  const info = useUnit(cancellation.$refundInfo);
  const choice = useUnit(cancellation.$choice);
  const conflict = useUnit(cancellation.$conflict);
  const pending = useUnit(lessonModel.updateLessonFx.pending);
  const { close, setChoice, confirm } = useUnit({
    close: cancellation.cancellationClosed,
    setChoice: cancellation.choiceChanged,
    confirm: cancellation.lessonCancellationConfirmed,
  });
  const onClose = () => {
    if (!pending) close();
  };
  if (!lesson || !info) return null;
  const { remainingAmount: available, refundedAmount: returned, nextLesson: next } = info;
  const amount = formatPaymentMoney(available);
  return (
    <Styled.Window open onClose={onClose} aria-labelledby={titleId}>
      <DialogTitle id={titleId}>Отменить урок?</DialogTitle>
      <PaymentDialogLayout.Body>
        <Box>
          <Typography variant="body1">
            <strong>{getLessonDisplayName(lesson)}</strong>
          </Typography>
          <Styled.Label variant="body2">{lessonTitle(lesson.startTime)}</Styled.Label>
        </Box>
        <Styled.Panel>
          <Styled.Row>
            <span>Получено</span>
            <strong>{formatPaymentMoney(info.receivedAmount)}</strong>
          </Styled.Row>
          <Styled.Row>
            <span>Возвращено</span>
            <span>{formatPaymentMoney(returned)}</span>
          </Styled.Row>
          <Styled.Row>
            <strong>Остаток</strong>
            <strong>{amount}</strong>
          </Styled.Row>
        </Styled.Panel>
        {info.payments && (
          <Box component="section" aria-label="Поступления по уроку">
            <Typography variant="subtitle2" gutterBottom>
              Поступления
            </Typography>
            {info.payments.map(({ receiptId, amount, date }) => (
              <Styled.Row key={receiptId}>
                <span>{date ? formatDate(date) : "Дата не указана"}</span>
                <strong>{formatPaymentMoney(amount)}</strong>
              </Styled.Row>
            ))}
          </Box>
        )}
        {conflict && <Alert severity="warning">{conflict}</Alert>}
        {next && available > 0 ? (
          <RadioGroup
            aria-label="Что сделать с остатком"
            value={choice ?? ""}
            onChange={(event) => setChoice(event.target.value === "stay" ? "stay" : "transfer")}
          >
            <FormControlLabel
              value="stay"
              control={<Radio />}
              label={
                <Box py={1}>
                  <Typography variant="body2">
                    <strong>Оставить {amount} за этим уроком</strong>
                  </Typography>
                  <Styled.Label variant="body2">
                    Остаток можно вернуть позже. Следующий урок останется неоплаченным.
                  </Styled.Label>
                </Box>
              }
            />
            <FormControlLabel
              value="transfer"
              control={<Radio />}
              label={
                <Box py={1}>
                  <Typography variant="body2">
                    <strong>Перенести {amount} на следующий урок</strong>
                  </Typography>
                  <Styled.Label variant="body2">
                    {next.nextLessonStudentName} · {formatDate(next.nextLessonStartTime)},{" "}
                    {formatTime(next.nextLessonStartTime)}. Урок будет отмечен как оплаченный.
                  </Styled.Label>
                </Box>
              }
            />
          </RadioGroup>
        ) : (
          <Alert severity="info">
            {available
              ? `Подходящего урока нет. За отменённым уроком останется ${amount}.`
              : "Вся сумма уже возвращена. Переносить нечего."}
          </Alert>
        )}
      </PaymentDialogLayout.Body>
      <PaymentDialogLayout.Actions>
        <Styled.DialogButton disabled={pending} onClick={onClose}>
          Назад
        </Styled.DialogButton>
        <Styled.DialogButton
          variant="contained"
          disabled={pending || Boolean(next && available && !choice)}
          onClick={confirm}
        >
          Отменить урок
        </Styled.DialogButton>
      </PaymentDialogLayout.Actions>
    </Styled.Window>
  );
};
