import type { FC } from "react";

import { Close as CloseIcon } from "@mui/icons-material";
import { Chip, Typography, useMediaQuery, useTheme } from "@mui/material";
import { useUnit } from "effector-react";

import {
  CompactDialogActions,
  ConfirmDialog,
  getStatusColor,
  getStatusLabel,
  useDialogCloseFocus,
} from "@shared";

import { LessonDetails } from "./LessonDetails";
import { LessonDialogActions } from "./LessonDialogActions";
import * as Styled from "./LessonViewDialog.styled";
import {
  lessonsModel,
  paymentRefundsModel,
  lessonBalance,
  hasMultipleLessonPayments,
} from "../../models";
import { RefundConfirmation } from "../PaymentRefund";

export const LessonViewDialog: FC = () => {
  const open = useUnit(lessonsModel.$isViewDialogOpen);
  const closeButtonRef = useDialogCloseFocus(open);
  const lesson = useUnit(lessonsModel.$viewingLesson);
  const confirmDialog = useUnit(lessonsModel.$confirmDialog);
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("sm"));

  const actions = useUnit({
    close: lessonsModel.viewDialogClosed,
    refund: paymentRefundsModel.lessonRefundOpened,
    confirmDialogClosed: lessonsModel.confirmDialogClosed,
  });

  if (!lesson) return null;
  const { retained } = lessonBalance(lesson);
  const close = actions.close;
  const openRefund = () => actions.refund(lesson);

  return (
    <Styled.Dialog
      open={open}
      onClose={close}
      maxWidth="sm"
      fullWidth
      fullScreen={isMobile}
      $isMobile={isMobile}
    >
      {isMobile && (
        <CompactDialogActions.CloseButton ref={closeButtonRef} aria-label="Закрыть" onClick={close}>
          <CloseIcon fontSize="small" />
        </CompactDialogActions.CloseButton>
      )}
      <Styled.Title $isMobile={isMobile}>
        <Typography component="span" variant="h6">
          Урок
        </Typography>
        <Chip
          component="span"
          label={getStatusLabel(lesson.status)}
          color={getStatusColor(lesson.status)}
          size="small"
        />
      </Styled.Title>

      <Styled.Content $isMobile={isMobile}>
        <RefundConfirmation location="lesson" id={lesson.id} />
        <LessonDetails lesson={lesson} />
      </Styled.Content>

      <Styled.ActionsBox $isMobile={isMobile}>
        <LessonDialogActions
          onClose={close}
          onRefund={retained > 0 && !hasMultipleLessonPayments(lesson) ? openRefund : undefined}
          lesson={lesson}
          isMobile={isMobile}
          closeButtonRef={closeButtonRef}
        />
      </Styled.ActionsBox>

      <ConfirmDialog
        open={open && confirmDialog.open}
        onClose={actions.confirmDialogClosed}
        onConfirm={confirmDialog.action}
        title={confirmDialog.title}
        message={confirmDialog.message}
        severity={confirmDialog.severity}
      />
    </Styled.Dialog>
  );
};
