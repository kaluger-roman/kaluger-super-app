import { useId } from "react";

import { Alert, Box, Button, Checkbox, DialogTitle, Switch, Typography } from "@mui/material";
import { useUnit } from "effector-react";

import { PaymentDialogLayout, STUDENT_TAX_RULE_LABELS } from "@shared";

import { LessonTaxApplyList } from "../LessonTaxApplyList";
import * as Styled from "./StudentTaxRuleDialog.styled";
import { studentTaxRuleModel } from "../../models";
import { canConfirmTaxRule, taxRuleCounts, taxRuleRows } from "../../models/studentTaxRule.helpers";

type StudentTaxRuleDialogProps = {
  studentId: string;
};

export const StudentTaxRuleDialog = ({ studentId }: StudentTaxRuleDialogProps) => {
  const titleId = useId();
  const draft = useUnit(studentTaxRuleModel.$draft);
  const actions = useUnit({
    change: studentTaxRuleModel.draftChanged,
    retry: studentTaxRuleModel.previewRequested,
    close: studentTaxRuleModel.dialogClosed,
    confirm: studentTaxRuleModel.confirmRequested,
  });
  if (!draft || draft.studentId !== studentId) return null;

  const busy = draft.phase !== "idle";
  const saving = draft.phase === "saving";
  const { selectedCount, changedCount, affectedReceipts } = taxRuleCounts(draft);
  const canRetry = draft.needsPreview || (draft.applyToExisting && !draft.preview);
  const error = canRetry ? (draft.previewError ?? draft.error) : draft.error;
  const { applyToExisting, includePaid, resetExceptions, studentName, currentRule, newRule } =
    draft;

  return (
    <Styled.RuleDialog
      open
      fullWidth
      maxWidth="sm"
      onClose={saving ? undefined : actions.close}
      aria-labelledby={titleId}
    >
      <DialogTitle id={titleId}>Изменить налоговый режим?</DialogTitle>
      <PaymentDialogLayout.Body aria-busy={busy}>
        <Typography variant="body2">
          <strong>{studentName}</strong> · {STUDENT_TAX_RULE_LABELS[currentRule]} →{" "}
          <strong>{STUDENT_TAX_RULE_LABELS[newRule]}</strong>
        </Typography>
        {error && (
          <Alert
            severity={canRetry ? "error" : "warning"}
            action={
              canRetry && (
                <Button onClick={actions.retry} disabled={busy}>
                  Повторить
                </Button>
              )
            }
          >
            {error}
          </Alert>
        )}
        <Styled.Setting
          label="Применить к существующим урокам"
          control={
            <Switch
              checked={applyToExisting}
              disabled={busy}
              onChange={(_, checked) => actions.change({ kind: "apply", checked })}
              size="small"
              slotProps={{ input: { role: "switch" } }}
            />
          }
        />
        {applyToExisting && (
          <>
            <Styled.Scopes>
              <Styled.Setting
                label="Включить оплаченные уроки"
                control={
                  <Checkbox
                    checked={includePaid}
                    size="small"
                    disabled={busy}
                    onChange={(_, checked) => actions.change({ kind: "includePaid", checked })}
                  />
                }
              />
              <Styled.Setting
                label="Сбросить ручные исключения"
                control={
                  <Checkbox
                    checked={resetExceptions}
                    size="small"
                    disabled={busy}
                    onChange={(_, checked) => actions.change({ kind: "resetExceptions", checked })}
                  />
                }
              />
            </Styled.Scopes>
            {draft.preview && (
              <LessonTaxApplyList
                mode={draft.period}
                month={draft.month}
                entries={taxRuleRows(draft)}
                selectedIds={draft.selectedIds}
                shown={draft.shown}
                targetMode={newRule}
                disabled={busy || draft.needsPreview}
                onModeChange={(period) => actions.change({ kind: "period", period })}
                onMonthChange={(month) => actions.change({ kind: "month", month })}
                onLessonToggle={(id, checked) => actions.change({ kind: "select", id, checked })}
                onGroupToggle={(checked) => actions.change({ kind: "selectGroup", checked })}
                onShowMore={() => actions.change({ kind: "more" })}
              />
            )}
          </>
        )}
      </PaymentDialogLayout.Body>

      {applyToExisting && (
        <Styled.Summary aria-live="polite" aria-label="Итог применения">
          <Box>
            <Styled.MetricValue variant="subtitle1">{selectedCount}</Styled.MetricValue>
            <Styled.MetricLabel variant="caption" color="text.secondary">
              Выбрано уроков
            </Styled.MetricLabel>
          </Box>
          <Box>
            <Styled.MetricValue variant="subtitle1">{changedCount}</Styled.MetricValue>
            <Styled.MetricLabel variant="caption" color="text.secondary">
              Изменятся уроки
            </Styled.MetricLabel>
          </Box>
          <Box>
            <Styled.MetricValue variant="subtitle1">{affectedReceipts}</Styled.MetricValue>
            <Styled.MetricLabel variant="caption" color="text.secondary">
              Затронутые поступления
            </Styled.MetricLabel>
          </Box>
        </Styled.Summary>
      )}

      <PaymentDialogLayout.Actions>
        <Button onClick={actions.close} disabled={saving}>
          Отмена
        </Button>
        <Button variant="contained" onClick={actions.confirm} disabled={!canConfirmTaxRule(draft)}>
          {selectedCount ? "Сохранить и применить" : "Сохранить правило"}
        </Button>
      </PaymentDialogLayout.Actions>
    </Styled.RuleDialog>
  );
};
