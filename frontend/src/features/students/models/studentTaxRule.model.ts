import { isAxiosError } from "axios";
import { attach, createEffect, createEvent, createStore, sample } from "effector";

import { studentModel, userModel } from "@entities";
import { extractAxiosError, studentsApi } from "@shared";
import type { ConfirmStudentTaxRuleDto, LessonTaxMode, Student } from "@shared";

import * as studentsModel from "./students.model";
import {
  applyTaxRulePreview,
  buildTaxRuleConfirmation,
  canConfirmTaxRule,
  changeTaxRuleDraft,
  createTaxRuleDraft,
  matchesTaxRuleRequest,
} from "./studentTaxRule.helpers";
import type {
  TaxRuleDraft,
  TaxRuleDraftChange,
  TaxRuleRequestContext,
} from "./studentTaxRule.types";

const $generation = createStore(0);
export const $draft = createStore<TaxRuleDraft | null>(null);
export const ruleChangeRequested = createEvent<{ student: Student; newRule: LessonTaxMode }>();
export const draftChanged = createEvent<TaxRuleDraftChange>();
export const previewRequested = createEvent();
export const confirmRequested = createEvent();
export const dialogClosed = createEvent();

const readTaxRulePreviewFx = createEffect((studentId: string) =>
  studentsApi.getTaxRulePreview(studentId)
);
const saveTaxRuleFx = createEffect(
  ({ studentId, data }: { studentId: string; data: ConfirmStudentTaxRuleDto }) =>
    studentsApi.confirmTaxRule(studentId, data)
);

export const loadTaxRulePreviewFx = attach({
  effect: readTaxRulePreviewFx,
  mapParams: ({ studentId }: TaxRuleRequestContext) => studentId,
});
export const confirmTaxRuleFx = attach({
  effect: saveTaxRuleFx,
  mapParams: ({ studentId, data }: TaxRuleRequestContext & { data: ConfirmStudentTaxRuleDto }) => ({
    studentId,
    data,
  }),
});

const opened = sample({
  clock: ruleChangeRequested,
  source: $generation,
  filter: (_, { student, newRule }) => student.taxRule !== newRule,
  fn: (generation, { student, newRule }) => createTaxRuleDraft(generation + 1, student, newRule),
});
sample({ clock: opened, target: $draft });
sample({ clock: opened, fn: ({ generation }) => generation, target: $generation });

sample({
  clock: opened,
  filter: ({ needsPreview }) => needsPreview,
  target: previewRequested,
});

sample({
  clock: draftChanged,
  source: $draft,
  fn: (draft, change) => (draft?.phase === "idle" ? changeTaxRuleDraft(draft, change) : draft),
  target: $draft,
});

const applyEnabled = sample({
  clock: draftChanged,
  filter: (change) => change.kind === "apply" && change.checked,
});
sample({
  clock: applyEnabled,
  source: $draft,
  filter: (draft) => draft?.applyToExisting === true && draft.preview === null,
  target: previewRequested,
});

const previewStarted = sample({
  clock: previewRequested,
  source: $draft,
  filter: (draft): draft is TaxRuleDraft => draft?.phase === "idle",
});
sample({
  clock: previewStarted,
  fn: (draft): TaxRuleDraft => ({ ...draft, phase: "preview" }),
  target: $draft,
});
sample({
  clock: previewStarted,
  fn: ({ studentId, generation }) => ({ studentId, generation }),
  target: loadTaxRulePreviewFx,
});

const previewLoaded = sample({
  clock: loadTaxRulePreviewFx.done,
  source: $draft,
  filter: (draft, { params, result }) =>
    matchesTaxRuleRequest(draft, params) && result.studentId === params.studentId,
  fn: (draft, { result }) => ({
    draft: draft ? applyTaxRulePreview(draft, result) : null,
    rule: result,
  }),
});
sample({ clock: previewLoaded, fn: ({ draft }) => draft, target: $draft });
sample({
  clock: previewLoaded,
  fn: ({ rule: { studentId, taxRule, taxRuleRevision } }) => ({
    studentId,
    taxRule,
    taxRuleRevision,
  }),
  target: studentModel.studentTaxRuleUpdated,
});

sample({
  clock: loadTaxRulePreviewFx.fail,
  source: $draft,
  fn: (draft, { params, error }): TaxRuleDraft | null =>
    matchesTaxRuleRequest(draft, params)
      ? {
          ...draft,
          phase: "idle",
          previewError: extractAxiosError(error, "Не удалось загрузить список уроков"),
        }
      : draft,
  target: $draft,
});

const confirmStarted = sample({
  clock: confirmRequested,
  source: $draft,
  filter: (draft): draft is TaxRuleDraft & { ruleRevision: number } =>
    draft !== null && canConfirmTaxRule(draft),
});
sample({
  clock: confirmStarted,
  fn: (draft): TaxRuleDraft => ({ ...draft, phase: "saving", error: null }),
  target: $draft,
});
sample({
  clock: confirmStarted,
  fn: (draft) => ({
    studentId: draft.studentId,
    generation: draft.generation,
    data: buildTaxRuleConfirmation(draft),
  }),
  target: confirmTaxRuleFx,
});

sample({ clock: confirmTaxRuleFx.doneData, target: studentModel.studentTaxRuleConfirmed });
sample({
  clock: confirmTaxRuleFx.done,
  source: $draft,
  filter: (draft, { params }) => matchesTaxRuleRequest(draft, params),
  fn: () => null,
  target: $draft,
});

const confirmationFailed = sample({
  clock: confirmTaxRuleFx.fail,
  source: $draft,
  filter: (draft, { params }) => matchesTaxRuleRequest(draft, params),
  fn: (_, { error }) => ({
    conflict:
      isAxiosError<{ code?: string }>(error) &&
      error.response?.status === 409 &&
      error.response.data?.code === "STUDENT_TAX_RULE_CONFLICT",
    error: extractAxiosError(error, "Не удалось изменить налоговый режим"),
  }),
});
sample({
  clock: confirmationFailed,
  source: $draft,
  fn: (draft, { conflict, error }): TaxRuleDraft | null =>
    draft
      ? {
          ...draft,
          error: conflict
            ? "Правило или уроки изменились. Проверьте обновлённый выбор и подтвердите снова."
            : error,
          needsPreview: conflict,
          phase: "idle",
        }
      : null,
  target: $draft,
});
sample({ clock: confirmationFailed, filter: ({ conflict }) => conflict, target: previewRequested });

sample({
  clock: dialogClosed,
  source: $draft,
  filter: (draft) => draft?.phase !== "saving",
  fn: () => null,
  target: $draft,
});
sample({
  clock: [
    studentsModel.viewDialogClosed,
    studentsModel.viewDialogOpened,
    studentsModel.StudentsPageGate.close,
    userModel.logoutUser,
    userModel.tutorSessionCleared,
  ],
  fn: () => null,
  target: $draft,
});
