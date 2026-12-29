import { createEvent, sample } from "effector";

import * as paymentCandidatesModel from "./paymentCandidates.model";
import type { PaymentDraft } from "./paymentDistribution.types";
import {
  applySinglePaymentChange,
  describeSinglePaymentChange,
  refreshSelectedPaymentDraft,
} from "./paymentWizard.helpers";
import type { SinglePaymentDraft } from "./paymentWizard.types";
import * as wizardState from "./paymentWizardState.model";

const { $single, $draft, $anchor, $selectedLessons, $step } = wizardState;

export const singleChanged = createEvent<SinglePaymentDraft>();
export const draftChanged = createEvent<PaymentDraft>();

const singleEdited = sample({
  clock: singleChanged,
  source: $single,
  fn: describeSinglePaymentChange,
});
sample({ clock: singleEdited, fn: ({ next }) => next, target: $single });
sample({
  clock: singleEdited,
  source: $draft,
  filter: (draft, { dateChanged, amountChanged, taxChanged }) =>
    draft.allocations.length > 0 && (dateChanged || amountChanged || taxChanged),
  fn: applySinglePaymentChange,
  target: $draft,
});
const selectedPaymentRefreshed = sample({
  clock: paymentCandidatesModel.$candidatePage.updates,
  source: { selected: $selectedLessons, anchor: $anchor, draft: $draft, step: $step },
  fn: refreshSelectedPaymentDraft,
}).filterMap((updated) => updated);
sample({
  clock: selectedPaymentRefreshed,
  fn: ({ selected }) => selected,
  target: $selectedLessons,
});
sample({ clock: selectedPaymentRefreshed, fn: ({ draft }) => draft, target: $draft });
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
