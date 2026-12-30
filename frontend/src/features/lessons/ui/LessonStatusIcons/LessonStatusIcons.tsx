import type { FC } from "react";

import { IconButton, Tooltip, Typography } from "@mui/material";
import { useUnit } from "effector-react";

import type { Lesson } from "@shared";
import { ConfirmStatusDialog, getLessonDisplayName } from "@shared";

import * as lessonStatusIconsModel from "./LessonStatusIcons.model";
import * as Styled from "./LessonStatusIcons.styled";
import {
  hasLinkedPayment,
  lessonsModel,
  paymentReceiptsModel,
  paymentWizardModel,
  paymentRefundsModel,
} from "../../models";
import * as lessonActionsModel from "../../models/lessonActions.model";

type Props = {
  lesson: Lesson;
};

export const LessonStatusIcons: FC<Props> = ({ lesson }) => {
  const openPaymentDialogFor = useUnit(lessonStatusIconsModel.$openPaymentDialogFor);
  const paymentVersion = useUnit(lessonStatusIconsModel.$paymentDialogVersion);
  const openHomeworkDialogFor = useUnit(lessonStatusIconsModel.$openHomeworkDialogFor);

  const actions = useUnit({
    lessonPaymentChanged: lessonActionsModel.lessonPaymentChanged,
    lessonHomeworkSentChanged: lessonActionsModel.lessonHomeworkSentChanged,
    paymentDialogOpened: lessonStatusIconsModel.paymentDialogOpened,
    paymentDialogClosed: lessonStatusIconsModel.paymentDialogClosed,
    lessonPaymentOpened: paymentWizardModel.lessonPaymentOpened,
    receiptDialogOpened: paymentReceiptsModel.receiptDialogOpened,
    viewLesson: lessonsModel.viewDialogOpened,
    blockedRemovalOpened: paymentRefundsModel.blockedRemovalOpened,
  });

  const paymentDialogOpen = openPaymentDialogFor === lesson.id;
  const homeworkDialogOpen = openHomeworkDialogFor === lesson.id;

  const handlePaymentClick = () => {
    if (lesson.paymentReceiptId && lesson.refundedAmount) {
      actions.blockedRemovalOpened(lesson.paymentReceiptId);
      return;
    }
    if (lesson.paymentReceiptId) actions.receiptDialogOpened(lesson.paymentReceiptId);
    else if (hasLinkedPayment(lesson)) actions.viewLesson(lesson);
    else if (lesson.isPaid)
      actions.paymentDialogOpened({
        lessonId: lesson.id,
        price: lesson.price,
        expectedPaymentUpdatedAt: lesson.updatedAt,
      });
    else actions.lessonPaymentOpened({ kind: "lesson", lesson, groupStudentId: lesson.studentId });
  };

  const handlePaymentConfirm = () => {
    actions.paymentDialogClosed();
    actions.lessonPaymentChanged({
      lessonId: lesson.id,
      isPaid: false,
      expectedPaymentUpdatedAt: paymentVersion ?? lesson.updatedAt,
    });
  };

  const handleHomeworkConfirm = () => {
    lessonStatusIconsModel.homeworkDialogClosed();
    actions.lessonHomeworkSentChanged({
      lessonId: lesson.id,
      isSent: !lesson.isHomeworkSentByTeacher,
    });
  };

  return (
    <Styled.Container>
      {lesson.price && lesson.status !== "CANCELLED" ? (
        <>
          <Tooltip title={lesson.isPaid ? "Оплачено" : "Не оплачено"}>
            <IconButton
              size="small"
              aria-label={
                lesson.isPaid
                  ? "Оплачено — нажмите чтобы изменить"
                  : "Не оплачено — нажмите чтобы отметить"
              }
              onClick={(e) => {
                e.stopPropagation();
                handlePaymentClick();
              }}
            >
              <Styled.PaymentIcon $isPaid={lesson.isPaid} fontSize="small" />
            </IconButton>
          </Tooltip>

          <ConfirmStatusDialog
            open={paymentDialogOpen}
            title="Отметить как неоплаченное"
            description={
              <>
                Вы уверены, что хотите отметить урок как <strong>неоплаченный</strong>?
                <Styled.DialogContent>
                  <Typography variant="body2" color="text.secondary">
                    Урок: <strong>{getLessonDisplayName(lesson)}</strong> • {lesson.price || 0} ₽
                  </Typography>
                </Styled.DialogContent>
              </>
            }
            confirmColor="warning"
            onClose={actions.paymentDialogClosed}
            onConfirm={handlePaymentConfirm}
          />
        </>
      ) : null}

      {lesson.homework !== undefined ? (
        <>
          <Tooltip title={lesson.isHomeworkSentByTeacher ? "ДЗ отправлено" : "ДЗ не отправлено"}>
            <IconButton
              size="small"
              aria-label={
                lesson.isHomeworkSentByTeacher
                  ? "ДЗ отправлено — нажмите чтобы изменить"
                  : "ДЗ не отправлено — нажмите чтобы отметить"
              }
              onClick={(e) => {
                e.stopPropagation();
                lessonStatusIconsModel.homeworkDialogOpened(lesson.id);
              }}
            >
              <Styled.HomeworkIcon
                $isSent={Boolean(lesson.isHomeworkSentByTeacher)}
                fontSize="small"
              />
            </IconButton>
          </Tooltip>

          <ConfirmStatusDialog
            open={homeworkDialogOpen}
            title={
              lesson.isHomeworkSentByTeacher
                ? "Отметить ДЗ как неотправленное"
                : "Отметить ДЗ как отправленное"
            }
            description={
              <>
                Вы уверены, что хотите изменить статус домашнего задания для урока?
                <Styled.DialogContent>
                  <Typography variant="body2" color="text.secondary">
                    Урок: <strong>{getLessonDisplayName(lesson)}</strong> • {lesson.price || 0} ₽
                  </Typography>
                </Styled.DialogContent>
              </>
            }
            onClose={() => lessonStatusIconsModel.homeworkDialogClosed()}
            onConfirm={handleHomeworkConfirm}
            confirmColor={lesson.isHomeworkSentByTeacher ? "warning" : "primary"}
          />
        </>
      ) : null}
    </Styled.Container>
  );
};
