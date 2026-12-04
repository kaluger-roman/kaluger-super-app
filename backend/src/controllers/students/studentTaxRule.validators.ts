import type { ConfirmTaxRuleRequest, SelectedTaxRuleLesson } from "../../types";
import { isLessonTaxMode, StudentTaxRuleError } from "../../utils";

const COMMAND_FIELDS = new Set<keyof ConfirmTaxRuleRequest>([
  "taxRule",
  "expectedRuleRevision",
  "includePaid",
  "resetExceptions",
  "lessons",
  "expectedChangedLessonCount",
  "expectedAffectedPaymentCount",
]);
const REVISION_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const invalidCommand = () => new StudentTaxRuleError(400, "Некорректные данные налогового правила");
const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

const parseSelectedLesson = (value: unknown): SelectedTaxRuleLesson => {
  if (
    !isRecord(value) ||
    Object.keys(value).length !== 2 ||
    typeof value.id !== "string" ||
    value.id.length === 0 ||
    typeof value.revision !== "string" ||
    !REVISION_PATTERN.test(value.revision)
  ) {
    throw invalidCommand();
  }
  return { id: value.id, revision: value.revision };
};

export const parseConfirmTaxRuleRequest = (value: unknown): ConfirmTaxRuleRequest => {
  if (!isRecord(value) || Object.keys(value).length !== COMMAND_FIELDS.size) {
    throw invalidCommand();
  }
  const {
    taxRule,
    expectedRuleRevision,
    includePaid,
    resetExceptions,
    lessons,
    expectedChangedLessonCount,
    expectedAffectedPaymentCount,
  } = value;
  if (
    !isLessonTaxMode(taxRule) ||
    !isCount(expectedRuleRevision) ||
    typeof includePaid !== "boolean" ||
    typeof resetExceptions !== "boolean" ||
    !Array.isArray(lessons) ||
    !isCount(expectedChangedLessonCount) ||
    !isCount(expectedAffectedPaymentCount)
  ) {
    throw invalidCommand();
  }
  const selected = lessons.map(parseSelectedLesson);
  if (new Set(selected.map(({ id }) => id)).size !== selected.length) {
    throw new StudentTaxRuleError(400, "Один и тот же урок выбран несколько раз");
  }
  return {
    taxRule,
    expectedRuleRevision,
    includePaid,
    resetExceptions,
    lessons: selected,
    expectedChangedLessonCount,
    expectedAffectedPaymentCount,
  };
};
