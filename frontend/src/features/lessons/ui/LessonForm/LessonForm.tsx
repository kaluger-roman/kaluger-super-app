import type { FC, KeyboardEvent } from "react";
import { useEffect } from "react";

import { Alert, Box, Button, useMediaQuery, useTheme } from "@mui/material";
import { useUnit } from "effector-react";

import { lessonModel } from "@entities";
import { ConfirmDialog } from "@shared/ui";

import { LessonFormContent, LessonFormActions } from "./components";
import * as Styled from "./LessonForm.styled";
import {
  lessonsModel,
  lessonFormModel,
  lessonCancellationModel,
  lessonFormReceiptModel,
} from "../../models";

export const LessonForm: FC = () => {
  const open = useUnit(lessonsModel.$isDialogOpen);
  const sourceLesson = useUnit(lessonsModel.$editingLesson);
  const editingLesson = useUnit(lessonFormModel.$editingLesson);
  const lesson = sourceLesson?.id === editingLesson?.id ? editingLesson : sourceLesson;
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("sm"));
  const lessonLoading = useUnit(lessonModel.$lessonApiIsLoading);
  const savingReceipt = useUnit(lessonFormReceiptModel.saveLessonWithReceiptFx.pending);
  const pendingReceipt = useUnit(lessonFormReceiptModel.$pendingReceipt);
  const pendingReceiptValid = useUnit(lessonFormReceiptModel.$pendingReceiptValid);
  const receiptError = useUnit(lessonFormReceiptModel.$error);
  const isLoading = lessonLoading || savingReceipt;

  const formData = useUnit(lessonFormModel.$formData);
  const errors = useUnit(lessonFormModel.$errors);
  const confirmDialog = useUnit(lessonFormModel.$confirmDialog);
  const canSubmit = useUnit(lessonFormModel.$canSubmit);

  const formOpened = useUnit(lessonFormModel.formOpened);
  const actions = useUnit({
    fieldChanged: lessonFormModel.fieldChanged,
    dateChanged: lessonFormModel.dateChanged,
    formSubmitted: lessonFormModel.formSubmitted,
    dialogClosed: lessonsModel.dialogClosed,
    dialogCancellationRequested: lessonCancellationModel.dialogCancellationRequested,
    confirmDialogClosed: lessonFormModel.confirmDialogClosed,
    resetPayment: lessonFormReceiptModel.editorPaymentReset,
  });

  useEffect(() => {
    formOpened({ lesson: sourceLesson, open });
  }, [sourceLesson, open, formOpened]);

  const handleChange = (field: string) => (e: { target?: { value: unknown } } | unknown) => {
    const value =
      e && typeof e === "object" && "target" in e
        ? (e as { target: { value: unknown } }).target.value
        : e;
    actions.fieldChanged({ field, value });
  };

  const handleDateChange = (field: "startTime" | "endTime") => (date: Date | null) => {
    actions.dateChanged({ field, value: date });
  };

  const setFormData = (updater: (prev: typeof formData) => typeof formData) => {
    const newData = updater(formData);
    Object.keys(newData).forEach((key) => {
      if (newData[key as keyof typeof newData] !== formData[key as keyof typeof formData]) {
        actions.fieldChanged({ field: key, value: newData[key as keyof typeof newData] });
      }
    });
  };

  const handleSubmit = () => {
    actions.formSubmitted();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (
      e.key === "Enter" &&
      !isLoading &&
      canSubmit &&
      !e.defaultPrevented &&
      e.target instanceof HTMLElement &&
      !e.target.closest("button, [role='button'], textarea, a[href]")
    ) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleClose = () => {
    if (!isLoading) {
      actions.dialogClosed();
    }
  };

  const handleCancelLesson = () => {
    if (lesson) {
      actions.dialogCancellationRequested({ lesson, origin: "edit" });
    }
  };

  return (
    <Styled.StyledDialog
      open={open}
      onClose={handleClose}
      maxWidth="md"
      fullWidth
      fullScreen={isMobile}
      $isMobile={isMobile}
    >
      <Styled.StyledDialogTitle $isMobile={isMobile}>
        {lesson ? "Редактировать урок" : "Создать новый урок"}
      </Styled.StyledDialogTitle>

      <Box onKeyDown={handleKeyDown}>
        <LessonFormContent
          formData={formData}
          errors={errors}
          isLoading={isLoading}
          isMobile={isMobile}
          lesson={lesson}
          handleChange={handleChange}
          handleDateChange={handleDateChange}
          setFormData={setFormData}
        />

        {pendingReceipt && (
          <Alert
            severity={pendingReceiptValid ? "info" : "warning"}
            action={
              <Button size="small" disabled={isLoading} onClick={actions.resetPayment}>
                Отменить добавление
              </Button>
            }
          >
            {pendingReceiptValid
              ? "Поступление будет записано при сохранении урока."
              : "Стоимость урока больше не предполагает доплату. Измените стоимость или отмените добавление поступления."}
          </Alert>
        )}
        {receiptError && <Alert severity="error">{receiptError}</Alert>}

        <LessonFormActions
          lesson={lesson}
          isLoading={isLoading}
          isMobile={isMobile}
          onClose={handleClose}
          onCancelLesson={handleCancelLesson}
          onSubmit={handleSubmit}
        />
      </Box>

      <ConfirmDialog
        open={confirmDialog.open}
        onClose={actions.confirmDialogClosed}
        onConfirm={confirmDialog.action}
        title={confirmDialog.title}
        message={confirmDialog.message}
        severity="warning"
      />
    </Styled.StyledDialog>
  );
};
