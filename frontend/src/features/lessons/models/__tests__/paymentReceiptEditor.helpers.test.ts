import { describe, expect, it } from "vitest";

import { groupPayment, partialPayment } from "./refundFixtures";
import { isPaymentDraftComplete } from "../paymentAmounts.helpers";
import {
  canEditReceiptToZero,
  receiptToDraft,
  refundEditError,
} from "../paymentReceiptEditor.helpers";

describe("correcting an individual paid lesson to zero", () => {
  const receipt = {
    ...groupPayment,
    isStandalone: true,
    receivedAmount: groupPayment.allocations[0].receivedAmount,
    allocations: [groupPayment.allocations[0]],
  };
  const draft = receiptToDraft(receipt);
  const zero = {
    ...draft,
    amount: "0,00",
    allocations: [{ ...draft.allocations[0], amount: "0" }],
  };
  it("allows explicit zero only for an unchanged living standalone share with no active refunds", () => {
    expect(canEditReceiptToZero(receipt, zero)).toBe(true);
    expect(isPaymentDraftComplete(zero, true)).toBe(true);
    expect(isPaymentDraftComplete(zero)).toBe(false);
    expect(canEditReceiptToZero({ ...receipt, isStandalone: false }, zero)).toBe(false);
    expect(canEditReceiptToZero({ ...receipt, refunds: partialPayment.refunds }, zero)).toBe(false);
    expect(
      canEditReceiptToZero(
        { ...receipt, allocations: [{ ...receipt.allocations[0], lessonId: null }] },
        zero
      )
    ).toBe(false);
    expect(
      canEditReceiptToZero(receipt, {
        ...zero,
        allocations: [...zero.allocations, ...receiptToDraft(groupPayment).allocations.slice(1)],
      })
    ).toBe(false);
  });

  it.each(["", "wrong", "0,001", "-0", "999999999999999"])(
    "does not interpret an invalid amount %j as zero",
    (amount) => {
      expect(isPaymentDraftComplete({ ...zero, amount }, true)).toBe(false);
      expect(
        isPaymentDraftComplete({ ...zero, allocations: [{ ...zero.allocations[0], amount }] }, true)
      ).toBe(false);
    }
  );
});

describe("preserving refund allocations while editing a receipt", () => {
  const draft = receiptToDraft(partialPayment);
  const withAmount = (amount: string) => ({
    ...draft,
    allocations: [{ ...draft.allocations[0], amount }, draft.allocations[1]],
  });
  it("keeps the refund attached at the exact amount already refunded", () => {
    expect(refundEditError(partialPayment, withAmount("300"))).toBeNull();
    expect(refundEditError(partialPayment, withAmount("299,99"))).toBe(
      "Сумма за урок не может быть меньше уже возвращённой."
    );
  });
  it("protects the refunded share and the date of the original receipt", () => {
    expect(refundEditError(partialPayment, { ...draft, allocations: [draft.allocations[1]] })).toBe(
      "Нельзя убрать урок, за который уже вернули деньги."
    );
    expect(refundEditError(partialPayment, { ...draft, date: "2025-12-06" })).toBe(
      "Дата оплаты не может быть позже возврата."
    );
    expect(refundEditError(partialPayment, { ...draft, date: "2025-12-05" })).toBeNull();
  });
});
