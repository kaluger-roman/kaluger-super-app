import { allSettled, fork, scopeBind } from "effector";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { studentModel } from "@entities";
import { lessonListLoadHandlers } from "@entities/lesson/testSeams.helpers";
import type { ConfirmStudentTaxRuleDto, StudentTaxRulePreview } from "@shared";

import { confirmed, lesson, preview, student } from "./studentTaxRule.fixtures";
import { server } from "../../../../__tests__/mocks/server";
import { taxRuleCounts, taxRuleRows } from "../studentTaxRule.helpers";
import * as model from "../studentTaxRule.model";

const captureConfirmation = () => {
  const save = vi.fn<
    ({
      studentId,
      data,
    }: {
      studentId: string;
      data: ConfirmStudentTaxRuleDto;
    }) => ReturnType<typeof HttpResponse.json>
  >(() => HttpResponse.json(confirmed));
  server.use(
    http.put("*/api/students/:id/tax-rule", async ({ params, request }) =>
      save({
        studentId: String(params.id),
        data: (await request.json()) as ConfirmStudentTaxRuleDto,
      })
    )
  );
  return save;
};

describe("student tax rule confirmation", () => {
  it("clears the load error after retrying a preview with the same rule revision", async () => {
    const load = vi
      .fn<() => Promise<StudentTaxRulePreview>>()
      .mockRejectedValueOnce(new Error("Unavailable"))
      .mockResolvedValueOnce(preview);
    const scope = fork({ handlers: [[model.loadTaxRulePreviewFx, load]] });
    await allSettled(model.ruleChangeRequested, {
      scope,
      params: { student, newRule: "withoutTax" },
    });
    await allSettled(model.draftChanged, { scope, params: { kind: "apply", checked: true } });
    expect(scope.getState(model.$draft)?.previewError).toBeTruthy();

    await allSettled(model.previewRequested, { scope });
    expect(scope.getState(model.$draft)).toMatchObject({
      preview,
      previewError: null,
      error: null,
    });
  });

  it("uses the card revision to confirm only the new rule without fetching lessons", async () => {
    const load = vi.fn(async () => preview);
    const save = captureConfirmation();
    const scope = fork({
      values: [[studentModel.$students, [student]]],
      handlers: [[model.loadTaxRulePreviewFx, load]],
    });

    await allSettled(model.ruleChangeRequested, {
      scope,
      params: { student, newRule: "withoutTax" },
    });
    await allSettled(model.confirmRequested, { scope });

    expect(load).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          taxRule: "withoutTax",
          expectedRuleRevision: 0,
          includePaid: false,
          resetExceptions: false,
          lessons: [],
          expectedChangedLessonCount: 0,
          expectedAffectedPaymentCount: 0,
        },
      })
    );
    expect(scope.getState(studentModel.$students)[0]).toMatchObject({
      taxRule: "withoutTax",
      taxRuleRevision: 1,
    });
    expect(scope.getState(model.$draft)).toBeNull();
  });

  it("selects all fifteen past lessons across portions and preserves the sixteen IDs on the month tab", async () => {
    const scope = fork({ handlers: [[model.loadTaxRulePreviewFx, async () => preview]] });
    await allSettled(model.ruleChangeRequested, {
      scope,
      params: { student, newRule: "withoutTax" },
    });
    await allSettled(model.draftChanged, { scope, params: { kind: "apply", checked: true } });

    const active = scope.getState(model.$draft);
    if (!active) throw new Error("Missing draft");
    expect(taxRuleRows(active).slice(0, active.shown)).toHaveLength(10);
    expect(taxRuleCounts(active)).toEqual({
      selectedCount: 0,
      changedCount: 0,
      affectedReceipts: 0,
    });

    await allSettled(model.draftChanged, { scope, params: { kind: "selectGroup", checked: true } });
    await allSettled(model.draftChanged, { scope, params: { kind: "period", period: "upcoming" } });
    await allSettled(model.draftChanged, {
      scope,
      params: { kind: "select", id: "lesson-19", checked: true },
    });
    await allSettled(model.draftChanged, { scope, params: { kind: "period", period: "month" } });

    const draft = scope.getState(model.$draft);
    if (!draft) throw new Error("Missing draft");
    expect(draft.selectedIds.size).toBe(16);
    expect(draft.selectedIds.has("lesson-1")).toBe(true);
    expect(taxRuleCounts(draft)).toEqual({
      selectedCount: 16,
      changedCount: 16,
      affectedReceipts: 0,
    });
  });

  it("requires both options for a paid exception, deduplicates a payment, and drops inaccessible selections", async () => {
    const scope = fork({ handlers: [[model.loadTaxRulePreviewFx, async () => preview]] });
    const change = scopeBind(model.draftChanged, { scope });
    await allSettled(model.ruleChangeRequested, {
      scope,
      params: { student, newRule: "withoutTax" },
    });
    await allSettled(model.draftChanged, { scope, params: { kind: "apply", checked: true } });

    change({ kind: "includePaid", checked: true });
    change({ kind: "select", id: "lesson-17", checked: true });
    expect(scope.getState(model.$draft)?.selectedIds.has("lesson-17")).toBe(false);

    change({ kind: "resetExceptions", checked: true });
    change({ kind: "select", id: "lesson-17", checked: true });
    change({ kind: "select", id: "lesson-16", checked: true });
    change({ kind: "period", period: "upcoming" });
    change({ kind: "select", id: "lesson-20", checked: true });
    const draft = scope.getState(model.$draft);
    if (!draft) throw new Error("Missing draft");
    expect(taxRuleCounts(draft)).toEqual({
      selectedCount: 3,
      changedCount: 3,
      affectedReceipts: 1,
    });

    change({ kind: "includePaid", checked: false });
    expect(scope.getState(model.$draft)?.selectedIds.size).toBe(0);
    await allSettled(model.dialogClosed, { scope });
    expect(scope.getState(model.$draft)).toBeNull();
  });

  it("counts each dependent receipt once when a lesson has multiple payments with independent tax flags", async () => {
    const paidAt = "2026-11-11T12:00:00Z";
    const dependentReceipt = {
      receiptId: "dependent-receipt",
      receivedAmount: 200,
      paymentDate: paidAt,
      taxIndependent: false,
    };
    const independentReceipt = {
      receiptId: "independent-receipt",
      receivedAmount: 800,
      paymentDate: paidAt,
      taxIndependent: true,
    };
    const mixedPreview: StudentTaxRulePreview = {
      ...preview,
      lessons: [
        lesson(1, {
          payment: {
            kind: "receipts",
            receivedAmount: 1000,
            receipts: [dependentReceipt, independentReceipt],
          },
        }),
        lesson(2, { payment: { kind: "receipt", ...dependentReceipt } }),
        lesson(3, { payment: { kind: "receipt", ...independentReceipt } }),
      ],
    };
    const save = captureConfirmation();
    const scope = fork({ handlers: [[model.loadTaxRulePreviewFx, async () => mixedPreview]] });
    await allSettled(model.ruleChangeRequested, {
      scope,
      params: { student, newRule: "withoutTax" },
    });
    await allSettled(model.draftChanged, { scope, params: { kind: "apply", checked: true } });
    await allSettled(model.draftChanged, { scope, params: { kind: "includePaid", checked: true } });
    await allSettled(model.draftChanged, { scope, params: { kind: "selectGroup", checked: true } });

    const draft = scope.getState(model.$draft);
    if (!draft) throw new Error("Missing draft");
    expect(taxRuleCounts(draft)).toEqual({
      selectedCount: 3,
      changedCount: 3,
      affectedReceipts: 1,
    });
    await allSettled(model.confirmRequested, { scope });
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ expectedAffectedPaymentCount: 1 }),
      })
    );
  });

  it("revalidates selections against a new snapshot after 409 and waits for another confirmation", async () => {
    const load = vi
      .fn()
      .mockResolvedValueOnce(preview)
      .mockResolvedValueOnce({
        ...preview,
        taxRuleRevision: 1,
        lessons: [
          lesson(1, { revision: "new-revision" }),
          lesson(2, {
            payment: { kind: "single", paymentDate: "2026-11-18T12:15:00Z", receivedAmount: 1200 },
          }),
        ],
      });
    const save = captureConfirmation()
      .mockReturnValueOnce(
        HttpResponse.json({ code: "STUDENT_TAX_RULE_CONFLICT" }, { status: 409 })
      )
      .mockReturnValueOnce(
        HttpResponse.json({ ...confirmed, taxRuleRevision: 2, changedLessonIds: ["lesson-1"] })
      );
    const scope = fork({
      handlers: [...lessonListLoadHandlers(), [model.loadTaxRulePreviewFx, load]],
    });

    await allSettled(model.ruleChangeRequested, {
      scope,
      params: { student, newRule: "withoutTax" },
    });
    await allSettled(model.draftChanged, { scope, params: { kind: "apply", checked: true } });
    await allSettled(model.draftChanged, { scope, params: { kind: "selectGroup", checked: true } });
    await allSettled(model.confirmRequested, { scope });

    expect(load).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0].data.lessons).toHaveLength(15);
    const draft = scope.getState(model.$draft);
    if (!draft) throw new Error("Missing draft");
    expect(draft).toMatchObject({
      selectedIds: new Set(["lesson-1"]),
      error: expect.stringContaining("подтвердите выбор"),
      needsPreview: false,
    });
    expect(taxRuleRows(draft)).toMatchObject([
      { id: "lesson-2", canSelect: false },
      { id: "lesson-1", canSelect: true },
    ]);

    await allSettled(model.confirmRequested, { scope });
    expect(save.mock.calls[1][0].data).toMatchObject({
      expectedRuleRevision: 1,
      lessons: [{ id: "lesson-1", revision: "new-revision" }],
      expectedChangedLessonCount: 1,
      expectedAffectedPaymentCount: 0,
    });
    expect(scope.getState(model.$draft)).toBeNull();

    await allSettled(model.confirmRequested, { scope });
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("ignores an earlier preview even when reopening the same student", async () => {
    let finishOld = (_: StudentTaxRulePreview) => undefined;
    const delayedPreview = new Promise<StudentTaxRulePreview>((resolve) => {
      finishOld = (data) => {
        resolve(data);
        return undefined;
      };
    });
    const scope = fork({
      handlers: [
        [
          model.loadTaxRulePreviewFx,
          vi
            .fn()
            .mockReturnValueOnce(delayedPreview)
            .mockResolvedValueOnce({ ...preview, taxRuleRevision: 1, lessons: [lesson(19)] }),
        ],
      ],
    });
    const open = scopeBind(model.ruleChangeRequested, { scope });
    const change = scopeBind(model.draftChanged, { scope });
    const close = scopeBind(model.dialogClosed, { scope });

    open({ student, newRule: "withoutTax" });
    const pending = allSettled(model.draftChanged, {
      scope,
      params: { kind: "apply", checked: true },
    });
    close();
    open({ student, newRule: "withoutTax" });
    change({ kind: "apply", checked: true });
    await Promise.resolve();
    finishOld(preview);
    await pending;

    expect(scope.getState(model.$draft)?.preview).toMatchObject({
      taxRuleRevision: 1,
      lessons: [{ id: "lesson-19" }],
    });
  });
});
