import { createEvent, sample } from "effector";

import type { PaymentDraft } from "./paymentDistribution.types";
import type { SinglePaymentDraft } from "./paymentWizard.types";
import * as wizardState from "./paymentWizardState.model";

const { $single, $draft, $anchor, $selectedLessons } = wizardState;

export const singleChanged = createEvent<SinglePaymentDraft>();
export const draftChanged = createEvent<PaymentDraft>();

const singleEdited = sample({
  clock: singleChanged,
  source: $single,
  fn: (previous, next) => {
    const amountChanged =
      next.amount !== previous.amount || Boolean(next.amountEdited && !previous.amountEdited);
    return {
      next: amountChanged || previous.amountEdited ? { ...next, amountEdited: true } : next,
      dateChanged: next.date !== previous.date,
      amountChanged,
      taxChanged: next.taxOverride !== previous.taxOverride,
    };
  },
});
sample({ clock: singleEdited, fn: ({ next }) => next, target: $single });
sample({
  clock: singleEdited,
  source: $draft,
  filter: (draft, { dateChanged, amountChanged, taxChanged }) =>
    draft.allocations.length > 0 && (dateChanged || amountChanged || taxChanged),
  fn: (draft, { next, dateChanged, amountChanged, taxChanged }) => ({
    ...draft,
    date: dateChanged ? next.date : draft.date,
    amount: amountChanged ? next.amount : draft.amount,
    ...(amountChanged && { amountEdited: true }),
    allocations: taxChanged
      ? draft.allocations.map((allocation, index) =>
          index === 0 ? { ...allocation, taxOverride: next.taxOverride } : allocation
        )
      : draft.allocations,
  }),
  target: $draft,
});
sample({ clock: draftChanged, target: $draft });
sample({
  clock: draftChanged,
  source: { anchor: $anchor, single: $single },
  filter: ({ anchor }) => anchor !== null,
  fn: ({ anchor, single }, draft) => {
    const taxOverride = draft.allocations.find(
      ({ lesson }) => lesson.id === anchor?.id
    )?.taxOverride;
    return taxOverride === single.taxOverride ? single : { ...single, taxOverride };
  },
  target: $single,
});
sample({
  clock: draftChanged,
  source: $selectedLessons,
  fn: (selected, draft) =>
    selected.filter(({ id }) => draft.allocations.some(({ lesson }) => lesson.id === id)),
  target: $selectedLessons,
});
