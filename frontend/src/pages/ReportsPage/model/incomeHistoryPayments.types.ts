import type { PaymentDraft } from "@features";
import type { IncomeHistoryItem } from "@shared";

export type IncomeHistoryMergeSource = { entry: IncomeHistoryItem; date: string };

export type IncomeHistoryMergePreview = { requestId: string; draft: PaymentDraft };
