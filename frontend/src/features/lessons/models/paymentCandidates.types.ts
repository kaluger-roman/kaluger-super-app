import type { PaymentCandidatesQuery } from "@shared";

export type PaymentCandidateContext = Pick<
  PaymentCandidatesQuery,
  "studentId" | "reference" | "anchorLessonId"
>;

export type CandidateRequest = {
  query: PaymentCandidatesQuery;
  version: number;
  tryLater?: boolean;
};
