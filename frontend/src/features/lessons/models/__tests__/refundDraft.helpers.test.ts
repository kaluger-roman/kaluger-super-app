import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { groupPayment, paidLesson, partialPayment } from "./refundFixtures";
import {
  receiptPayment,
  getRefundBalance,
  lessonBalance,
  sourceError,
} from "../paymentRefunds.helpers";
import type { RefundDraft, RefundTarget } from "../paymentRefunds.types";
import { buildRefund, fullBalance, initialDraft, validateRefund } from "../refundDraft.helpers";

const target: RefundTarget = { kind: "receipt", id: "group", location: "history" };
const payment = receiptPayment(partialPayment);
const input = (overrides: Partial<RefundDraft> = {}): RefundDraft => ({
  amount: "1700",
  shares: ["900", "800"],
  day: "2025-12-05",
  distribute: true,
  ...overrides,
});

describe("refund arithmetic and validation", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2025-12-10T12:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("uses the net balance of all active refunds and the selected share", () => {
    expect(getRefundBalance(payment)).toEqual({ returned: 300, available: 1700 });
    expect(fullBalance(payment)).toEqual({ amount: "1700", shares: ["900", "800"] });
    expect(initialDraft(payment, target)).toEqual({ ...input(), day: "2025-12-10" });
    const lessonTarget: RefundTarget = { ...target, lessonId: "a", location: "lesson" };
    expect(initialDraft(payment, lessonTarget)).toMatchObject({ amount: "900", distribute: false });
    expect(
      validateRefund(payment, lessonTarget, input({ amount: "0,01", distribute: false }))
    ).toMatchObject({
      available: 900,
      returned: 300,
      total: 1,
      shares: ["0,01", "0"],
      allocated: 1,
      invalid: false,
      rows: [
        { remaining: 899.99, returned: 300 },
        { remaining: 800, returned: 0 },
      ],
    });
  });
  it.each([
    ["500", ["100", "900"], [false, true], -50000, false, true],
    ["1700,01", ["900,01", "800"], [true, false], 0, true, true],
    ["1700", ["900", "800"], [false, false], 0, false, false],
    ["0,01", ["0", "0,01"], [false, false], 0, false, false],
    ["800", ["-0", "800"], [true, false], 0, false, true],
    ["800", ["", "800"], [true, false], 0, false, true],
    ["800", ["0,001", "800"], [true, false], 0, false, true],
    ["800", ["00,00", "800"], [false, false], 0, false, false],
    ["800", [" 0.0 ", "800"], [false, false], 0, false, false],
    ["800", ["0.", "800"], [true, false], 0, false, true],
    ["800", ["0.000", "800"], [true, false], 0, false, true],
  ] as const)(
    "validates %s and allocation %j",
    (amount, shares, invalidShares, difference, overLimit, invalid) => {
      const validation = validateRefund(payment, target, input({ amount, shares: [...shares] }));
      expect(validation?.rows.map((row) => row.invalid)).toEqual([...invalidShares]);
      expect(validation).toMatchObject({
        difference,
        overLimit,
        invalid,
        hasInvalidShares: invalidShares.some(Boolean),
      });
    }
  );
  it.each([
    ["2025-11-23", true],
    ["2025-11-24", false],
    ["2025-12-10", false],
    ["2025-12-11", true],
    ["2025-11-31", true],
    ["", true],
  ] as const)("validates the refund day %s", (day, invalidDay) => {
    expect(validateRefund(payment, target, input({ day }))).toMatchObject({
      invalidDay,
      invalid: invalidDay,
    });
  });
  it("creates a command in exact kopecks, including zero and detached shares", () => {
    const detached = {
      ...payment,
      parts: payment.parts.map((part, index) =>
        index === 1 ? { ...part, lessonId: null, deleted: true } : part
      ),
    };
    const validation = validateRefund(
      detached,
      target,
      input({ amount: "0,01", shares: ["0", "0,01"] })
    );
    expect(validation?.invalid).toBe(false);
    if (!validation) throw new Error("Missing validation");
    expect(buildRefund(detached, target, "2025-12-05", validation)).toEqual({
      id: "group",
      kind: "receipt",
      expectedRevision: "v2",
      date: "2025-12-05",
      amountKopecks: 1,
      allocations: [
        { allocationId: "one", amountKopecks: 0 },
        { allocationId: "two", amountKopecks: 1 },
      ],
    });
  });
  it("shows a zero available balance and rejects a refund on an exhausted share", () => {
    const exhausted = receiptPayment({
      ...groupPayment,
      allocations: [
        { ...groupPayment.allocations[0], refundedAmount: 1200 },
        groupPayment.allocations[1],
      ],
      refunds: [
        {
          id: "full",
          date: "2025-12-05",
          amount: 1200,
          allocations: [{ allocationId: "one", amount: 1200 }],
        },
      ],
    });
    const lessonTarget: RefundTarget = { ...target, location: "lesson", lessonId: "a" };
    expect(sourceError(lessonTarget, exhausted)).toContain("0 ₽");
    expect(
      validateRefund(exhausted, lessonTarget, input({ amount: "0,01", distribute: false }))
    ).toMatchObject({ available: 0, overLimit: true, invalid: true });
  });
  it("compares the retained amount in kopecks with the announced price", () => {
    expect(
      lessonBalance({ ...paidLesson, receivedAmount: 1000.01, refundedAmount: 0.01 })
    ).toMatchObject({ retained: 1000, mismatch: false });
    expect(
      lessonBalance({ ...paidLesson, receivedAmount: 1000, refundedAmount: 1000 })
    ).toMatchObject({ retained: 0, mismatch: true });
  });
});
