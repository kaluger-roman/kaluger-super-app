import type { FC } from "react";

import { Box, Checkbox, Typography } from "@mui/material";

import { LessonPickerLayout as Styled } from "@shared";

import { formatPaymentLessonTime, formatPaymentMoney } from "../../PaymentDistribution";
import type { PaymentLesson } from "../../PaymentDistribution";

type PaymentLessonOptionProps = {
  lesson: PaymentLesson;
  checked: boolean;
  current?: boolean;
  showYear?: boolean;
  unavailable?: boolean;
  onToggle?: () => void;
};

export const PaymentLessonOption: FC<PaymentLessonOptionProps> = ({
  lesson,
  checked,
  current = false,
  showYear = false,
  unavailable = false,
  onToggle,
}) => (
  <Styled.Row>
    <Styled.Choice
      control={<Checkbox checked={checked} disabled={current || unavailable} />}
      onChange={onToggle}
      label={
        <Box>
          {current && <Styled.Position variant="caption">Текущий урок</Styled.Position>}
          {unavailable && <Styled.Position variant="caption">Уже в поступлении</Styled.Position>}
          <Styled.LessonName variant="body2">{lesson.subject}</Styled.LessonName>
          <Typography variant="caption" color="text.secondary">
            {formatPaymentLessonTime(lesson, showYear)}
            {!current && ` · ${lesson.status}`}
          </Typography>
        </Box>
      }
    />
    <Styled.Price variant="body2">
      {lesson.remainingAmount !== undefined && lesson.remainingAmount !== lesson.price ? (
        <>Остаток {formatPaymentMoney(lesson.remainingAmount)}</>
      ) : (
        formatPaymentMoney(lesson.price)
      )}
    </Styled.Price>
  </Styled.Row>
);
