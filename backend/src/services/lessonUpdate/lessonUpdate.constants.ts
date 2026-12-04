import { LESSON_PAYMENT_INCLUDE } from "../lessonsQuery";

export const UPDATED_LESSON_INCLUDE = {
  student: {
    select: {
      id: true,
      name: true,
      taxRule: true,
      taxRuleRevision: true,
      studentUser: { select: { id: true } },
    },
  },
  ...LESSON_PAYMENT_INCLUDE,
} as const;
