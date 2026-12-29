import { Typography } from "@mui/material";

import type { Lesson } from "@shared";

import { lessonBalance } from "../../../models";
import { formatPaymentMoney } from "../../PaymentDistribution";
import * as Styled from "../PaymentRefund.styled";

type Props = { lesson: Lesson };

export const LessonRefundSummary = ({ lesson }: Props) => {
  const { received, returned, retained } = lessonBalance(lesson);
  if (!lesson.isPaid || !returned) return null;
  return (
    <Styled.LessonBalance>
      <Typography variant="body2">
        Получено <strong>{formatPaymentMoney(received)}</strong> · Возвращено{" "}
        <Styled.Negative>{formatPaymentMoney(returned)}</Styled.Negative>
      </Typography>
      <Typography variant="body2">
        Осталось за урок <strong>{formatPaymentMoney(retained)}</strong>
      </Typography>
    </Styled.LessonBalance>
  );
};
