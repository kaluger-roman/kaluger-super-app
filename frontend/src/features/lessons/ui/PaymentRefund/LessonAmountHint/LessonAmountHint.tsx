import { ErrorRounded } from "@mui/icons-material";
import { ClickAwayListener, Tooltip, useMediaQuery, useTheme } from "@mui/material";

import { useTooltipTrigger } from "@shared";
import type { Lesson } from "@shared";

import * as Styled from "./LessonAmountHint.styled";
import { lessonBalance } from "../../../models";
import { formatPaymentMoney } from "../../PaymentDistribution";

type Props = { lesson: Lesson };

export const LessonAmountHint = ({ lesson }: Props) => {
  const { mismatch, received, returned, retained } = lessonBalance(lesson);
  const { isOpen, open, close, handleClick, handlePointerEnter, handlePointerLeave } =
    useTooltipTrigger();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("sm"));
  if (!mismatch) return null;
  return (
    <ClickAwayListener onClickAway={close}>
      <Tooltip
        slots={{ popper: Styled.HintPopper }}
        arrow
        open={isOpen}
        onClose={close}
        placement={isMobile ? "top" : "right"}
        describeChild
        disableHoverListener
        disableFocusListener
        disableTouchListener
        title={
          <Styled.Amounts>
            <span>Стоимость урока</span>
            <span>{formatPaymentMoney(lesson.price ?? 0)}</span>
            <span>Получено</span>
            <span>{formatPaymentMoney(received)}</span>
            {returned > 0 && (
              <>
                <span>Возвращено</span>
                <span>{formatPaymentMoney(returned)}</span>
                <Styled.BalanceRow role="group" aria-label="Осталось за урок">
                  <strong>Осталось за урок</strong>
                  <strong>{formatPaymentMoney(retained)}</strong>
                </Styled.BalanceRow>
              </>
            )}
          </Styled.Amounts>
        }
      >
        <Styled.Trigger
          aria-label={`Зачтено ${formatPaymentMoney(retained)}. Оплата отличается от стоимости урока`}
          onClick={handleClick}
          onPointerEnter={handlePointerEnter}
          onPointerLeave={handlePointerLeave}
          onFocus={open}
          onBlur={close}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") event.stopPropagation();
            if (event.key === "Escape") close();
          }}
        >
          <ErrorRounded aria-hidden />
          <span>Зачтено {formatPaymentMoney(retained)}</span>
        </Styled.Trigger>
      </Tooltip>
    </ClickAwayListener>
  );
};
