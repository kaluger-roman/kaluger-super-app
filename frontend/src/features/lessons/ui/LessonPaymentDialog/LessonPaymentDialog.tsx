import { type FC, useId } from "react";

import { ArrowBack } from "@mui/icons-material";
import { Alert, Button, Dialog, Typography } from "@mui/material";
import { useUnit } from "effector-react";

import { pluralize } from "@shared";

import { PaymentDialogHeading } from "./PaymentDialogHeading";
import { PaymentSingleStep } from "./PaymentSingleStep";
import { PaymentStudentPicker } from "./PaymentStudentPicker";
import { paymentReceiptsModel, paymentWizardModel, paymentWizardSubmitModel } from "../../models";
import { PaymentDialogLayout, PaymentDistribution } from "../PaymentDistribution";
import { PaymentLessonPicker } from "../PaymentLessonPicker";

export const LessonPaymentDialog: FC = () => {
  const titleId = useId();
  const entry = useUnit(paymentWizardModel.$entry);
  const step = useUnit(paymentWizardModel.$step);
  const anchor = useUnit(paymentWizardModel.$anchor);
  const studentName = useUnit(paymentWizardModel.$studentName);
  const single = useUnit(paymentWizardModel.$single);
  const amountError = useUnit(paymentWizardModel.$singleAmountError);
  const draft = useUnit(paymentWizardModel.$draft);
  const selected = useUnit(paymentWizardModel.$selectedLessons);
  const chosen = useUnit(paymentWizardModel.$chosenLessons);
  const chosenTotal = useUnit(paymentWizardModel.$chosenTotal);
  const canContinue = useUnit(paymentWizardModel.$canContinue);
  const saving = useUnit(paymentReceiptsModel.createReceiptFx.pending);
  const error = useUnit(paymentWizardSubmitModel.$error);
  const callbacks = useUnit({
    close: paymentWizardModel.paymentWizardClosed,
    singleChanged: paymentWizardModel.singleChanged,
    addLessons: paymentWizardModel.addLessonsRequested,
    toggleCandidate: paymentWizardModel.candidateToggled,
    draftChanged: paymentWizardModel.draftChanged,
    back: paymentWizardModel.wizardBackRequested,
    next: paymentWizardModel.wizardContinued,
    submitSingle: paymentWizardSubmitModel.singlePaymentSubmitted,
    submitGrouped: paymentWizardSubmitModel.groupedPaymentSubmitted,
  });

  if (!entry) return null;
  const titles = {
    single:
      entry.kind === "lesson" && entry.lesson.isPaid ? "Добавить оплату" : "Отметить как оплачено",
    student: "Записать поступление",
    pick: anchor ? "Добавить уроки" : "Выбрать уроки",
    distribute: anchor ? "Оплата нескольких уроков" : "Записать поступление",
  };
  const selectedLabel = pluralize(chosen.length, ["урок", "урока", "уроков"]);
  const advance = () => {
    if (step === "pick" || step === "student") {
      callbacks.next(step);
    } else if (step === "single") {
      callbacks.submitSingle(crypto.randomUUID());
    } else {
      callbacks.submitGrouped(crypto.randomUUID());
    }
  };
  const close = () => !saving && callbacks.close();

  return (
    <Dialog
      open
      onClose={close}
      maxWidth="sm"
      fullWidth
      aria-labelledby={titleId}
      onKeyDown={(event) => {
        if (event.key !== "Enter") return;
        event.stopPropagation();
        if (
          step === "single" &&
          event.target instanceof HTMLInputElement &&
          event.target.type !== "checkbox"
        ) {
          event.preventDefault();
          if (canContinue) advance();
        }
      }}
    >
      <PaymentDialogHeading
        titleId={titleId}
        title={titles[step]}
        canClose={entry.kind === "reports"}
        saving={saving}
        onClose={close}
      />
      <PaymentDialogLayout.Body>
        {step === "single" && anchor && (
          <PaymentSingleStep
            lesson={anchor}
            studentName={studentName}
            single={single}
            amountError={amountError}
            groupAvailable={entry.kind === "lesson" && Boolean(entry.groupStudentId)}
            onChange={callbacks.singleChanged}
            onAddLessons={callbacks.addLessons}
          />
        )}

        {step === "student" && <PaymentStudentPicker />}

        {step === "pick" && (
          <PaymentLessonPicker
            studentName={studentName}
            currentLesson={anchor ?? undefined}
            referenceDate={anchor?.startTime ?? (entry.kind === "reports" ? entry.reference : "")}
            selectedIds={selected.map(({ id }) => id)}
            selectedLabel={selectedLabel}
            selectedTotal={chosenTotal}
            onToggle={callbacks.toggleCandidate}
          />
        )}

        {step === "distribute" && (
          <>
            <Typography variant="body2">
              <strong>{studentName}</strong> · {selectedLabel} в одном поступлении
            </Typography>
            <PaymentDistribution
              draft={draft}
              onChange={callbacks.draftChanged}
              canRemoveLesson
              lockedLessonId={anchor?.id}
            />
          </>
        )}
        {error && <Alert severity="error">{error}</Alert>}
      </PaymentDialogLayout.Body>
      <PaymentDialogLayout.Actions>
        {step === "single" || step === "student" ? (
          <Button onClick={close} disabled={saving}>
            Отмена
          </Button>
        ) : (
          <Button startIcon={<ArrowBack />} onClick={callbacks.back} disabled={saving}>
            Назад
          </Button>
        )}
        <Button variant="contained" disabled={!canContinue} onClick={advance}>
          {step === "single"
            ? "Подтвердить"
            : step === "distribute"
              ? "Сохранить поступление"
              : "Продолжить"}
        </Button>
      </PaymentDialogLayout.Actions>
    </Dialog>
  );
};
