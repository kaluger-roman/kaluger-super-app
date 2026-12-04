import type { LessonTaxMode, StudentTaxRulePreview, StudentTaxRuleSnapshot } from "@shared";

type TaxRulePeriod = "past" | "upcoming" | "month";

export type TaxRuleDraft = {
  generation: number;
  studentId: string;
  studentName: string;
  newRule: LessonTaxMode;
  currentRule: StudentTaxRuleSnapshot["taxRule"];
  ruleRevision: number | undefined;
  preview: StudentTaxRulePreview | null;
  applyToExisting: boolean;
  includePaid: boolean;
  resetExceptions: boolean;
  selectedIds: ReadonlySet<string>;
  period: TaxRulePeriod;
  month: string;
  shown: number;
  phase: "idle" | "preview" | "saving";
  needsPreview: boolean;
  error: string | null;
  previewError: string | null;
};

export type TaxRuleDraftChange =
  | { kind: "apply"; checked: boolean }
  | { kind: "includePaid"; checked: boolean }
  | { kind: "resetExceptions"; checked: boolean }
  | { kind: "select"; id: string; checked: boolean }
  | { kind: "selectGroup"; checked: boolean }
  | { kind: "period"; period: TaxRulePeriod }
  | { kind: "month"; month: string }
  | { kind: "more" };

export type TaxRuleRequestContext = Pick<TaxRuleDraft, "studentId" | "generation">;
