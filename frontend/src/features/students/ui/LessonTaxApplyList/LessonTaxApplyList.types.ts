import type { LessonTaxMode, TaxRuleLesson } from "@shared";

export type LessonTaxApplyMode = "past" | "upcoming" | "month";

export type LessonTaxApplyCandidate = TaxRuleLesson & { canSelect: boolean };

export type LessonTaxApplyListProps = {
  mode: LessonTaxApplyMode;
  month: string;
  entries: LessonTaxApplyCandidate[];
  selectedIds: ReadonlySet<string>;
  shown: number;
  targetMode: LessonTaxMode;
  disabled: boolean;
  onModeChange: (mode: LessonTaxApplyMode) => void;
  onMonthChange: (month: string) => void;
  onLessonToggle: (id: string, checked: boolean) => void;
  onGroupToggle: (checked: boolean) => void;
  onShowMore: () => void;
};
