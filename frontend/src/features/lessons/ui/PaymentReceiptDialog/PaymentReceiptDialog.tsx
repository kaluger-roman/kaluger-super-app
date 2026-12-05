import type { FC } from "react";

import { Alert, Button, Dialog, DialogTitle, Typography } from "@mui/material";
import { useUnit } from "effector-react";

import { isPaymentDateMissing, pluralize } from "@shared";

import { PaymentReceiptDetails } from "./PaymentReceiptDetails";
import {
  paymentReceiptEditorModel,
  paymentReceiptEditorSubmitModel,
  paymentReceiptsModel,
} from "../../models";
import { PaymentDialogLayout, PaymentDistribution } from "../PaymentDistribution";
import { PaymentLessonPicker } from "../PaymentLessonPicker";
import { PaymentSplitDialog } from "../PaymentSplitDialog";

export const PaymentReceiptDialog: FC = () => {
  const id = useUnit(paymentReceiptsModel.$receiptId);
  const receipt = useUnit(paymentReceiptsModel.$receipt);
  const loadError = useUnit(paymentReceiptsModel.$receiptError);
  const stage = useUnit(paymentReceiptEditorModel.$stage);
  const draft = useUnit(paymentReceiptEditorModel.$editDraft);
  const picked = useUnit(paymentReceiptEditorModel.$pickedCandidates);
  const canEdit = useUnit(paymentReceiptEditorSubmitModel.$canEdit);
  const canVoid = useUnit(paymentReceiptEditorSubmitModel.$canVoid);
  const saving = useUnit(paymentReceiptEditorModel.$saving);
  const error = useUnit(paymentReceiptEditorSubmitModel.$error);
  const actions = useUnit({
    close: paymentReceiptsModel.receiptDialogClosed,
    reload: paymentReceiptsModel.receiptReloadRequested,
    changeStage: paymentReceiptEditorModel.editorStageChanged,
    changeDraft: paymentReceiptEditorModel.editDraftChanged,
    addAllocation: paymentReceiptEditorModel.addAllocationRequested,
    toggleCandidate: paymentReceiptEditorModel.candidateChosen,
    applyCandidates: paymentReceiptEditorModel.pickedCandidatesApplied,
    backToEdit: paymentReceiptEditorModel.backToEdit,
    edit: paymentReceiptEditorModel.submitReceiptEdit,
    voidReceipt: paymentReceiptEditorModel.submitReceiptVoid,
  });
  const close = () => {
    if (!saving) actions.close();
  };
  if (!id) return null;
  if (stage === "split" && receipt) return <PaymentSplitDialog receipt={receipt} onClose={close} />;
  const heading = {
    details: "Детали поступления",
    edit: "Изменить поступление",
    pick: "Добавить уроки",
    split: "Разделить поступление",
    void: "Исключить ошибочное поступление",
  }[stage];
  const excluded = receipt?.allocations.some(
    ({ allocationId }) => !draft.allocations.some(({ lesson }) => lesson.id === allocationId)
  );

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={close} aria-labelledby="receipt-details-title">
      <DialogTitle id="receipt-details-title">{heading}</DialogTitle>
      <PaymentDialogLayout.Body>
        {loadError && (
          <Alert severity="error" action={<Button onClick={actions.reload}>Повторить</Button>}>
            {loadError}
          </Alert>
        )}
        {receipt && stage !== "pick" && (
          <Typography variant="body2">
            <strong>{receipt.studentName}</strong> ·{" "}
            {pluralize(receipt.allocations.length, ["урок", "урока", "уроков"])}
          </Typography>
        )}
        {receipt && stage === "edit" && (
          <>
            {draft.date === receipt.date && isPaymentDateMissing(receipt) && (
              <Typography component="p" variant="caption" color="text.secondary">
                Дата оплаты не указана. Показан день из отчёта.
              </Typography>
            )}
            <PaymentDistribution draft={draft} onChange={actions.changeDraft} canRemoveLesson />
            {receipt.studentId && (
              <Button variant="outlined" onClick={actions.addAllocation}>
                Добавить уроки
              </Button>
            )}
            {excluded && (
              <Alert severity="info">У исключённого урока будет снята отметка об оплате.</Alert>
            )}
          </>
        )}
        {receipt && stage === "pick" && (
          <PaymentLessonPicker
            studentName={receipt.studentName}
            referenceDate={receipt.date}
            selectedIds={picked.map(({ id: lessonId }) => lessonId)}
            selectedLabel={pluralize(picked.length, ["урок", "урока", "уроков"])}
            selectedTotal={
              picked.reduce((total, { price }) => total + Math.round(price * 100), 0) / 100
            }
            onToggle={actions.toggleCandidate}
          />
        )}
        {receipt && (stage === "details" || stage === "void") && (
          <PaymentReceiptDetails receipt={receipt} confirmingVoid={stage === "void"} />
        )}
        {error && (
          <Alert severity="error" action={<Button onClick={actions.reload}>Обновить</Button>}>
            {error}
          </Alert>
        )}
      </PaymentDialogLayout.Body>
      <PaymentDialogLayout.Actions>
        {stage === "details" ? (
          <Button onClick={close}>Закрыть</Button>
        ) : (
          <Button
            onClick={stage === "pick" ? actions.backToEdit : () => actions.changeStage("details")}
            disabled={saving}
          >
            Назад
          </Button>
        )}
        {stage === "edit" && (
          <Button
            variant="contained"
            disabled={!canEdit}
            onClick={() => actions.edit(crypto.randomUUID())}
          >
            Сохранить изменения
          </Button>
        )}
        {stage === "pick" && (
          <Button
            variant="contained"
            disabled={picked.length === 0}
            onClick={actions.applyCandidates}
          >
            Добавить выбранные
          </Button>
        )}
        {stage === "void" && (
          <Button
            color="error"
            variant="contained"
            disabled={!canVoid}
            onClick={() => actions.voidReceipt(crypto.randomUUID())}
          >
            Исключить поступление
          </Button>
        )}
      </PaymentDialogLayout.Actions>
    </Dialog>
  );
};
