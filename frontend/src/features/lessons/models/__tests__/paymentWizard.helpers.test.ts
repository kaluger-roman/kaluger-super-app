import { describe, expect, it } from "vitest";

import type { Lesson, PaymentCandidate } from "@shared";

import { toAnchorCandidate } from "../paymentPresentation.helpers";
import {
  applySinglePaymentChange,
  defaultSinglePayment,
  describeSinglePaymentChange,
  preparePaymentDraft,
  refreshDraftAnchor,
  refreshSinglePayment,
} from "../paymentWizard.helpers";

const lesson: Lesson = {
  id: "one",
  studentId: "pupil",
  subject: "MATHEMATICS",
  lessonType: "SCHOOL",
  status: "COMPLETED",
  isPaid: true,
  price: 1000,
  receivedAmount: 200,
  startTime: "2026-01-01T10:00:00Z",
  endTime: "2026-01-01T11:00:00Z",
  createdAt: "2026-01-01T09:00:00Z",
  updatedAt: "2026-01-01T09:00:00Z",
};
const empty = { date: "", amount: "", allocations: [] };
const later = { ...lesson, receivedAmount: 700, updatedAt: "2026-01-02T09:00:00Z" };
const initial = () => preparePaymentDraft(empty, [toAnchorCandidate(lesson)], "2026-01-01");

describe("refreshing draft payment amounts", () => {
  it("keeps changes to the single-payment date, total and tax choice when returning to distribution", () => {
    const draft = preparePaymentDraft(
      empty,
      [toAnchorCandidate(lesson), toAnchorCandidate({ ...lesson, id: "two" })],
      "2026-01-01"
    );
    const change = describeSinglePaymentChange(
      { date: "2026-01-01", amount: "800" },
      { date: "2026-01-03", amount: "1400", taxOverride: true }
    );

    expect(applySinglePaymentChange(draft, change)).toEqual({
      ...draft,
      date: "2026-01-03",
      amount: "1400",
      amountEdited: true,
      allocations: [{ ...draft.allocations[0], taxOverride: true }, draft.allocations[1]],
    });
  });

  it.each([false, true])(
    "keeps the grouped total when only the single-payment date and tax change (manual: %s)",
    (manual) => {
      const prepared = preparePaymentDraft(
        empty,
        [toAnchorCandidate(lesson), toAnchorCandidate({ ...lesson, id: "two" })],
        "2026-01-01"
      );
      const draft = manual ? { ...prepared, amount: "1500", amountEdited: true } : prepared;
      const change = describeSinglePaymentChange(
        { date: "2026-01-01", amount: "800" },
        { date: "2026-01-03", amount: "800", taxOverride: true }
      );

      expect(applySinglePaymentChange(draft, change)).toEqual({
        ...draft,
        date: "2026-01-03",
        allocations: [{ ...draft.allocations[0], taxOverride: true }, draft.allocations[1]],
      });
    }
  );

  it("updates default amounts when the anchor receives another payment", () => {
    const refreshed = refreshDraftAnchor(initial(), later);
    expect(refreshed.amount).toBe("300");
    expect(refreshed.allocations[0].amount).toBe("300");
  });

  it("preserves explicitly recorded amounts even when they equal a default", () => {
    const draft = initial();
    const manual = {
      ...draft,
      amountEdited: true,
      allocations: [{ ...draft.allocations[0], amountEdited: true }],
    };
    const refreshed = refreshDraftAnchor(manual, later);
    expect(refreshed.amount).toBe("800");
    expect(refreshed.allocations[0].amount).toBe("800");
    const single = refreshSinglePayment(
      { ...defaultSinglePayment(lesson), amountEdited: true },
      lesson,
      later
    );
    expect(single.amount).toBe("800");
  });

  it("preserves manual amounts when consecutive refreshed balances temporarily match them", () => {
    const draft = initial();
    const manual = {
      ...draft,
      amount: "600",
      amountEdited: true,
      allocations: [{ ...draft.allocations[0], amount: "600", amountEdited: true }],
    };
    const matched = refreshDraftAnchor(manual, { ...later, receivedAmount: 400 });
    const refreshed = refreshDraftAnchor(matched, {
      ...later,
      receivedAmount: 600,
      updatedAt: "2026-01-03T09:00:00Z",
    });
    expect(refreshed.amount).toBe("600");
    expect(refreshed.allocations[0]).toMatchObject({
      amount: "600",
      lesson: { remainingAmount: 400 },
    });
  });

  it("preserves deliberate amounts when the candidate changes", () => {
    const draft = initial();
    const manual = {
      ...draft,
      amount: "600",
      allocations: [{ ...draft.allocations[0], amount: "600" }],
    };
    const updated: PaymentCandidate = toAnchorCandidate(later);
    const refreshed = preparePaymentDraft(manual, [updated], "2026-01-01");
    expect(refreshed.amount).toBe("600");
    expect(refreshed.allocations[0]).toMatchObject({
      amount: "600",
      lesson: { remainingAmount: 300 },
    });
  });
});
