import type { Lesson } from "@shared";
import { toDateKey } from "@shared";

export const groupLessonsByDay = (
  state: Record<string, Lesson[]>,
  lessons: Lesson[]
): Record<string, Lesson[]> => {
  const lessonsByDay: Record<string, Lesson[]> = {};
  lessons.forEach((lesson) => {
    const dateKey = toDateKey(lesson.startTime);
    if (!lessonsByDay[dateKey]) {
      lessonsByDay[dateKey] = [];
    }
    lessonsByDay[dateKey].push(lesson);
  });
  return { ...state, ...lessonsByDay };
};

export const addLessonToSchedule = (
  state: Record<string, Lesson[]>,
  newLesson: Lesson
): Record<string, Lesson[]> => {
  const dateKey = toDateKey(newLesson.startTime);
  const dayLessons = state[dateKey] || [];
  return {
    ...state,
    [dateKey]: [...dayLessons, newLesson],
  };
};

export const updateLessonInSchedule = (
  state: Record<string, Lesson[]>,
  updatedLesson: Lesson
): Record<string, Lesson[]> => {
  const known = Object.values(state)
    .flat()
    .find(({ id }) => id === updatedLesson.id);
  const latest = keepLatestLessonState(updatedLesson, known);
  const newState = { ...state };

  Object.keys(newState).forEach((key) => {
    newState[key] = newState[key].filter((lesson) => lesson.id !== updatedLesson.id);
    if (newState[key].length === 0) {
      delete newState[key];
    }
  });

  const dateKey = toDateKey(latest.startTime);
  const dayLessons = newState[dateKey] || [];
  newState[dateKey] = [...dayLessons, latest];

  return newState;
};

export const removeLessonFromSchedule = (
  state: Record<string, Lesson[]>,
  removedId: string
): Record<string, Lesson[]> => {
  const newState = { ...state };
  Object.keys(newState).forEach((dateKey) => {
    newState[dateKey] = newState[dateKey].filter((lesson) => lesson.id !== removedId);
    if (newState[dateKey].length === 0) {
      delete newState[dateKey];
    }
  });
  return newState;
};

export const canApplyLessonUpdate = (known: Lesson | undefined, incoming: Lesson): boolean => {
  if (!known || known.id !== incoming.id) return false;
  if (known.updatedAt !== incoming.updatedAt) return known.updatedAt < incoming.updatedAt;
  const knownAllocations = known.paymentAllocations;
  const incomingAllocations = incoming.paymentAllocations;
  if (knownAllocations && incomingAllocations) {
    // Compare each receipt's counter only with the same receipt. Changes to the
    // allocation set are versioned by the lesson's updatedAt.
    return knownAllocations.every((allocation) => {
      const next = incomingAllocations.find(
        ({ allocationId }) => allocationId === allocation.allocationId
      );
      return !next || allocation.refundRevision <= next.refundRevision;
    });
  }
  // The counter belongs to one receipt. A first refund can also materialize an individual payment.
  if (
    known.paymentReceiptId &&
    incoming.paymentReceiptId &&
    known.paymentReceiptId !== incoming.paymentReceiptId
  ) {
    return true;
  }
  return (known.refundRevision ?? 0) <= (incoming.refundRevision ?? 0);
};

export const keepLatestLessonState = (incoming: Lesson, known?: Lesson | null): Lesson => {
  if (!known || known.id !== incoming.id) return incoming;
  const [base, other] = canApplyLessonUpdate(known, incoming)
    ? [incoming, known]
    : [known, incoming];
  const otherTaxAt = other.taxUpdatedAt ?? other.updatedAt;
  const otherHasNewerTax = other.tax && otherTaxAt > (base.taxUpdatedAt ?? base.updatedAt);
  const otherHasNewerRule =
    other.studentId === base.studentId &&
    (other.inheritedTaxRuleRevision ?? -1) > (base.inheritedTaxRuleRevision ?? -1);
  if (!otherHasNewerTax && !otherHasNewerRule) return base;
  return {
    ...base,
    ...(otherHasNewerTax && {
      tax: other.tax,
      isTaxExempt: other.isTaxExempt,
      taxUpdatedAt: otherTaxAt,
      ...(base.paymentAllocations && {
        paymentAllocations: base.paymentAllocations.map((allocation) =>
          allocation.taxIndependent
            ? allocation
            : { ...allocation, isTaxExempt: other.isTaxExempt ?? allocation.isTaxExempt }
        ),
      }),
    }),
    ...(otherHasNewerRule && {
      inheritedTaxMode: other.inheritedTaxMode,
      inheritedTaxRuleRevision: other.inheritedTaxRuleRevision,
    }),
  };
};

export const keepLatestLessonsTax = (incoming: Lesson[], known: Lesson[]): Lesson[] => {
  const previous = new Map(known.map((lesson) => [lesson.id, lesson]));
  return incoming.map((lesson) => keepLatestLessonState(lesson, previous.get(lesson.id)));
};

export const mergeScheduleLessons = (
  state: Record<string, Lesson[]>,
  loaded: Lesson[]
): Record<string, Lesson[]> => {
  const returnedDays = new Set(loaded.map(({ startTime }) => toDateKey(startTime)));
  const current = keepLatestLessonsTax(loaded, Object.values(state).flat());
  return groupLessonsByDay(
    state,
    current.filter(({ startTime }) => returnedDays.has(toDateKey(startTime)))
  );
};
