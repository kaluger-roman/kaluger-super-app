import type {
  AllocateCommissionInput,
  CommissionAllocation,
  CommissionCredit,
  CommissionCreditState,
  CommissionLessonInput,
} from "../types";

// Whole kopecks everywhere: a chain of min()/subtraction on rouble floats
// drifts, and "repaid + remaining === commissionAmount" must hold exactly.
const toKopecks = (amount: number) => Math.round(amount * 100);

type CommissionPaymentInput = CommissionLessonInput & { allocationId?: string };

const compareIds = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// A lesson can be flagged paid without a paymentDate, so the lesson date is
// the fallback — the same effective date the statistics period uses.
const getEffectivePaymentDate = (lesson: CommissionLessonInput) =>
  (lesson.paymentDate ?? lesson.startTime).getTime();

// Lessons that are not paid yet have no payment order to follow, so the
// forecast walks them in the order they will be taught.
const compareByStartTimeThenId = (a: CommissionLessonInput, b: CommissionLessonInput) => {
  const byStartTime = a.startTime.getTime() - b.startTime.getTime();
  if (byStartTime !== 0) return byStartTime;

  return compareIds(a.id, b.id);
};

// Repayment follows the order money actually arrived: the period a write-off
// lands in is decided by the payment date, so allocating by any other order
// would let a late payment for an early lesson rewrite a closed period.
// Lessons prepaid on one date are then repaid in the order they are taught.
const compareByPaymentThenStartTime = (a: CommissionPaymentInput, b: CommissionPaymentInput) => {
  const byPayment = getEffectivePaymentDate(a) - getEffectivePaymentDate(b);
  if (byPayment !== 0) return byPayment;

  return compareByStartTimeThenId(a, b) || compareIds(a.allocationId ?? "", b.allocationId ?? "");
};

const paymentInputs = (lesson: CommissionLessonInput): CommissionPaymentInput[] =>
  lesson.paymentAllocations?.length
    ? lesson.paymentAllocations.map(({ id, amount, paymentDate }) => ({
        ...lesson,
        allocationId: id,
        receivedAmount: amount,
        paymentDate,
      }))
    : [lesson];

const isFactEligible = (lesson: CommissionLessonInput) =>
  lesson.status === "COMPLETED" && lesson.isPaid;

const isForecastEligible = (lesson: CommissionLessonInput) =>
  lesson.status === "SCHEDULED" ||
  lesson.status === "RESCHEDULED" ||
  lesson.status === "IN_PROGRESS" ||
  (lesson.status === "COMPLETED" && !lesson.isPaid);

// A paid lesson repays the commission with the money that actually arrived;
// the forecast can only assume the lesson price.
const getReceivedAmount = (lesson: CommissionLessonInput) => lesson.receivedAmount ?? 0;

const getPrice = (lesson: CommissionLessonInput) => lesson.price ?? 0;

const runPass = (
  lessons: CommissionPaymentInput[],
  startRemainingKop: number,
  isEligible: (lesson: CommissionLessonInput) => boolean,
  getAmount: (lesson: CommissionLessonInput) => number,
  state: CommissionCreditState,
  creditByLessonId: Map<string, CommissionCredit>,
  creditByAllocationId: Map<string, CommissionCredit>
) => {
  let remainingKop = startRemainingKop;

  for (const lesson of lessons) {
    if (remainingKop <= 0) break;

    const amountKop = toKopecks(getAmount(lesson));
    if (amountKop <= 0 || !isEligible(lesson)) continue;

    const creditKop = Math.min(remainingKop, amountKop);
    const previousKop = toKopecks(creditByLessonId.get(lesson.id)?.amount ?? 0);
    creditByLessonId.set(lesson.id, { amount: (previousKop + creditKop) / 100, state });
    if (lesson.allocationId) {
      creditByAllocationId.set(lesson.allocationId, { amount: creditKop / 100, state });
    }
    remainingKop -= creditKop;
  }

  return remainingKop;
};

export const allocateCommission = ({
  commissionAmount,
  lessons,
}: AllocateCommissionInput): CommissionAllocation => {
  const creditByLessonId = new Map<string, CommissionCredit>();
  const creditByAllocationId = new Map<string, CommissionCredit>();
  const commissionKop = toKopecks(commissionAmount);

  if (commissionKop <= 0) {
    return { repaid: 0, remaining: 0, creditByLessonId, creditByAllocationId };
  }

  // The forecast pass starts from what the fact pass left over, so an unpaid
  // early lesson can never eat into the actually written-off amount.
  const factRemainingKop = runPass(
    lessons.flatMap(paymentInputs).sort(compareByPaymentThenStartTime),
    commissionKop,
    isFactEligible,
    getReceivedAmount,
    "FACT",
    creditByLessonId,
    creditByAllocationId
  );
  runPass(
    [...lessons].sort(compareByStartTimeThenId),
    factRemainingKop,
    isForecastEligible,
    getPrice,
    "FORECAST",
    creditByLessonId,
    creditByAllocationId
  );

  return {
    repaid: (commissionKop - factRemainingKop) / 100,
    remaining: factRemainingKop / 100,
    creditByLessonId,
    creditByAllocationId,
  };
};
