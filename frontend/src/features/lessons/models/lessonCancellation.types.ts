import type {
  Lesson,
  LessonCancellationInfo,
  RefundCancellationChoice,
  RefundCancellationInfo,
  UpdateLessonDto,
} from "@shared";

export type CancellationOrigin = "list" | "view" | "edit";
export type CancellationRequest = { lesson: Lesson; origin: CancellationOrigin };
export type CancellationCommand = { id: string; data: UpdateLessonDto };
export type CancellationResult = { lesson: Lesson; info: LessonCancellationInfo };
export type CancellationState = {
  lesson: Lesson | null;
  info: RefundCancellationInfo | null;
  choice: RefundCancellationChoice | null;
  loading: CancellationRequest | null;
  pending: boolean;
};
