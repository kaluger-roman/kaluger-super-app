import { ThemeProvider } from "@mui/material";
import { AdapterDateFns } from "@mui/x-date-pickers/AdapterDateFns";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { allSettled, fork, scopeBind } from "effector";
import { Provider } from "effector-react";
import { describe, expect, it, vi } from "vitest";

import { userModel } from "@entities";
import { lessonListLoadHandlers } from "@entities/lesson/testSeams.helpers";
import { theme } from "@shared";
import type { Lesson, PaymentCandidate, PaymentCandidatesPage, Student } from "@shared";

import {
  lessonsModel,
  paymentCandidatesModel,
  paymentReceiptsModel,
  paymentStudentsModel,
  paymentWizardModel,
} from "../../../models";
import type { CandidateRequest } from "../../../models/paymentCandidates.types";
import { LessonPaymentDialog } from "../LessonPaymentDialog";

const candidate = (
  id: string,
  price: number,
  startTime = "2026-12-01T10:00:00.000Z"
): PaymentCandidate => ({
  id,
  price,
  receivedAmount: 0,
  refundedAmount: 0,
  remainingAmount: price,
  isTaxExempt: false,
  subject: "MATHEMATICS",
  lessonType: "SCHOOL",
  startTime,
  endTime: "2026-12-03T11:00:00.000Z",
  status: "SCHEDULED",
  updatedAt: "2026-11-30T10:00:00.000Z",
});
const anchor: Lesson = {
  ...candidate("anchor", 1200, "2026-12-03T10:00:00.000Z"),
  studentId: "pupil",
  isPaid: false,
  receivedAmount: null,
  createdAt: "2026-11-30T10:00:00.000Z",
};
const student = (id: string, name: string): Student => ({
  id,
  name,
  archived: false,
  createdAt: "2026-11-30T10:00:00.000Z",
  updatedAt: "2026-11-30T10:00:00.000Z",
});

const renderWizard = (scope: ReturnType<typeof fork>) =>
  render(
    <Provider value={scope}>
      <ThemeProvider theme={theme}>
        <LocalizationProvider dateAdapter={AdapterDateFns}>
          <LessonPaymentDialog />
        </LocalizationProvider>
      </ThemeProvider>
    </Provider>
  );

const choices = async () => within(await screen.findByRole("group", { name: "Доступные уроки" }));

describe("LessonPaymentDialog", () => {
  it("записывает доплату за пробный урок как новое самостоятельное поступление с отдельным налогом", async () => {
    const save = vi.fn(() => ({ receiptId: "topup", affectedLessonIds: [] }));
    const partial = { ...anchor, studentId: null, isPaid: true, price: 1000, receivedAmount: 200 };
    const scope = fork({
      handlers: [...lessonListLoadHandlers(), [paymentReceiptsModel.createReceiptFx, save]],
    });
    await allSettled(paymentWizardModel.lessonPaymentOpened, {
      scope,
      params: { kind: "lesson", lesson: partial, groupStudentId: null },
    });
    renderWizard(scope);
    expect(screen.getByLabelText("Получено (₽)")).toHaveValue(800);
    await userEvent.click(screen.getByRole("checkbox", { name: "Без налога" }));
    await userEvent.click(screen.getByRole("button", { name: "Подтвердить" }));
    expect(save).toHaveBeenCalledOnce();
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        studentId: null,
        standalone: true,
        amountKopecks: 80000,
        allocations: [
          {
            lessonId: partial.id,
            expectedUpdatedAt: partial.updatedAt,
            amountKopecks: 80000,
            isTaxExempt: true,
          },
        ],
      })
    );
  });

  it("keeps a zero initial payment valid after returning the tax checkbox to its original state", async () => {
    const onPaymentChange = vi.fn();
    const scope = fork();
    await allSettled(paymentWizardModel.lessonPaymentOpened, {
      scope,
      params: { kind: "lesson", lesson: anchor, groupStudentId: "pupil", onPaymentChange },
    });
    renderWizard(scope);
    const tax = screen.getByRole("checkbox", { name: "Без налога" });
    fireEvent.change(screen.getByLabelText("Получено (₽)"), { target: { value: "0" } });
    await userEvent.click(tax);
    await userEvent.click(tax);
    expect(tax).not.toBeChecked();
    const confirm = screen.getByRole("button", { name: "Подтвердить" });
    expect(confirm).toBeEnabled();
    await userEvent.click(confirm);
    expect(onPaymentChange).toHaveBeenCalledWith(anchor.id, true, expect.any(String), 0);
  });

  it.each(["reselect", "reload"])("refreshes the selected candidate after %s", async (refresh) => {
    const extra = candidate("other-lesson", 800);
    const latest = {
      ...extra,
      isTaxExempt: true,
      receivedAmount: 500,
      remainingAmount: 300,
      updatedAt: "2026-12-03T11:00:00.000Z",
    };
    const save = vi.fn(() => ({ receiptId: "payment", affectedLessonIds: [] }));
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [paymentReceiptsModel.createReceiptFx, save],
        [
          paymentCandidatesModel.loadCandidatesFx,
          ({ query }: CandidateRequest) => ({
            lessons: [query.mode === "month" ? latest : extra],
            total: 1,
            nextCursor: null,
          }),
        ],
      ],
    });
    await allSettled(paymentWizardModel.lessonPaymentOpened, {
      scope,
      params: { kind: "lesson", lesson: anchor, groupStudentId: "pupil" },
    });
    await allSettled(paymentWizardModel.addLessonsRequested, { scope });
    await allSettled(paymentWizardModel.candidateToggled, { scope, params: extra });
    await allSettled(paymentWizardModel.wizardContinued, { scope, params: "pick" });
    await allSettled(paymentWizardModel.wizardBackRequested, { scope });
    if (refresh === "reselect") {
      await allSettled(paymentWizardModel.candidateToggled, { scope, params: extra });
      await allSettled(paymentWizardModel.candidateToggled, { scope, params: latest });
    } else {
      await allSettled(paymentCandidatesModel.candidateModeChanged, { scope, params: "month" });
    }
    await allSettled(paymentWizardModel.wizardContinued, { scope, params: "pick" });
    renderWizard(scope);
    const tax = screen.getAllByRole("checkbox", { name: /^Без налога за / });
    expect(tax[1]).toBeChecked();
    expect(screen.getByLabelText("Получено")).toHaveValue("1500");
    expect(screen.getAllByRole("textbox", { name: /^Зачтено за / })[1]).toHaveValue("300");
    await userEvent.click(screen.getByRole("button", { name: "Сохранить поступление" }));
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        allocations: [
          expect.objectContaining({ lessonId: anchor.id }),
          { lessonId: latest.id, expectedUpdatedAt: latest.updatedAt, amountKopecks: 30000 },
        ],
      })
    );
  });

  it.each([false, true])(
    "rebases a late candidate response while distributing a payment (manual amounts: %s)",
    async (manual) => {
      const extra = candidate("late-candidate", 800);
      const latest = {
        ...extra,
        receivedAmount: 500,
        remainingAmount: 300,
        isTaxExempt: true,
        updatedAt: "2026-12-03T11:00:00.000Z",
      };
      let finishLoading: (page: PaymentCandidatesPage) => void = () => undefined;
      const delayed = new Promise<PaymentCandidatesPage>((resolve) => {
        finishLoading = resolve;
      });
      const load = vi.fn(({ query }: CandidateRequest) =>
        query.mode === "month" ? delayed : { lessons: [extra], total: 1, nextCursor: null }
      );
      const save = vi.fn(() => ({ receiptId: "payment", affectedLessonIds: [] }));
      const scope = fork({
        handlers: [
          ...lessonListLoadHandlers(),
          [paymentCandidatesModel.loadCandidatesFx, load],
          [paymentReceiptsModel.createReceiptFx, save],
        ],
      });
      await allSettled(paymentWizardModel.lessonPaymentOpened, {
        scope,
        params: { kind: "lesson", lesson: anchor, groupStudentId: "pupil" },
      });
      await allSettled(paymentWizardModel.addLessonsRequested, { scope });
      renderWizard(scope);
      fireEvent.click((await choices()).getByRole("checkbox"));
      fireEvent.click(screen.getByRole("tab", { name: "По месяцу" }));
      await vi.waitFor(() =>
        expect(load).toHaveBeenLastCalledWith(
          expect.objectContaining({
            query: expect.objectContaining({ mode: "month", month: "2026-12" }),
          })
        )
      );
      fireEvent.click(screen.getByRole("button", { name: "Продолжить" }));
      const total = screen.getByLabelText("Получено");
      const share = screen.getAllByRole("textbox", { name: /^Зачтено за / })[1];
      expect(total).toHaveValue("2000");
      expect(share).toHaveValue("800");
      if (manual) {
        fireEvent.change(share, { target: { value: "400" } });
        fireEvent.change(total, { target: { value: "1600" } });
      }

      await act(async () => {
        finishLoading({ lessons: [latest], total: 1, nextCursor: null });
        await allSettled(scope);
      });

      const amount = manual ? 400 : 300;
      expect(total).toHaveValue(String(1200 + amount));
      expect(share).toHaveValue(String(amount));
      expect(screen.getAllByRole("checkbox", { name: /^Без налога за / })[1]).toBeChecked();
      await userEvent.click(screen.getByRole("button", { name: "Сохранить поступление" }));
      expect(save).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          amountKopecks: (1200 + amount) * 100,
          allocations: [
            expect.objectContaining({ lessonId: anchor.id, amountKopecks: 120000 }),
            {
              lessonId: latest.id,
              expectedUpdatedAt: latest.updatedAt,
              amountKopecks: amount * 100,
            },
          ],
        })
      );
    }
  );

  it("retains edited payment terms when refreshing a paid lesson's version", async () => {
    const paid = { ...anchor, price: 1000, isPaid: true, receivedAmount: 1000 };
    const updated = { ...paid, updatedAt: "2026-12-03T11:00:00.000Z" };
    const scope = fork({ handlers: [[lessonsModel.refreshPaidLessonFx, () => updated]] });
    await allSettled(paymentWizardModel.lessonPaymentOpened, {
      scope,
      params: {
        kind: "lesson",
        lesson: { ...paid, price: 1200, isTaxExempt: true, taxUpdatedAt: updated.updatedAt },
        groupStudentId: "pupil",
        deferReceipt: true,
        editorTerms: { price: 1200, taxChoice: "withoutTax" },
      },
    });
    renderWizard(scope);
    expect(screen.getByLabelText("Получено (₽)")).toHaveValue(200);
    expect(screen.getByRole("checkbox", { name: "Без налога" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Подтвердить" })).toBeEnabled();
  });

  it("keeps a selected separate tax choice when the refreshed lesson has the same tax mode", async () => {
    const conflict = {
      isAxiosError: true,
      response: { status: 409, data: { error: "Урок изменился" } },
    };
    const updated = { ...anchor, isTaxExempt: true, updatedAt: "2026-12-03T11:00:00.000Z" };
    const save = vi
      .fn()
      .mockRejectedValueOnce(conflict)
      .mockResolvedValueOnce({ receiptId: "saved", affectedLessonIds: [] });
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [paymentReceiptsModel.createReceiptFx, save],
        [lessonsModel.refreshPaidLessonFx, () => updated],
      ],
    });
    await allSettled(paymentWizardModel.lessonPaymentOpened, {
      scope,
      params: { kind: "lesson", lesson: anchor, groupStudentId: "pupil" },
    });
    renderWizard(scope);
    await userEvent.click(screen.getByRole("checkbox", { name: "Без налога" }));
    await userEvent.click(screen.getByRole("button", { name: "Подтвердить" }));
    await screen.findByText(/Текущий урок обновлён/);
    await userEvent.click(screen.getByRole("button", { name: "Подтвердить" }));
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith(
      expect.objectContaining({
        allocations: [
          {
            lessonId: anchor.id,
            expectedUpdatedAt: updated.updatedAt,
            amountKopecks: 120000,
            isTaxExempt: true,
          },
        ],
      })
    );
  });

  it("disables a separately taxed payment when a refreshed unpaid lesson has no price", async () => {
    const scope = fork();
    await allSettled(paymentWizardModel.lessonPaymentOpened, {
      scope,
      params: { kind: "lesson", lesson: anchor, groupStudentId: "pupil" },
    });
    renderWizard(scope);
    fireEvent.change(screen.getByLabelText("Получено (₽)"), { target: { value: "500" } });
    await userEvent.click(screen.getByRole("checkbox", { name: "Без налога" }));
    await act(async () => {
      await allSettled(paymentReceiptsModel.receiptLessonRefreshed, {
        scope,
        params: { ...anchor, price: 0, updatedAt: "2026-12-03T11:00:00.000Z" },
      });
    });
    expect(screen.getByLabelText("Получено (₽)")).toHaveValue(500);
    expect(screen.getByRole("button", { name: "Подтвердить" })).toBeDisabled();
  });

  it("requires reopening payment if the lesson was reassigned to another student", async () => {
    const scope = fork();
    await allSettled(paymentWizardModel.lessonPaymentOpened, {
      scope,
      params: { kind: "lesson", lesson: anchor, groupStudentId: "pupil" },
    });
    renderWizard(scope);
    await userEvent.click(screen.getByRole("checkbox", { name: "Без налога" }));
    await allSettled(paymentReceiptsModel.receiptLessonRefreshed, {
      scope,
      params: {
        ...anchor,
        studentId: "another",
        isTaxExempt: true,
        updatedAt: "2026-12-03T11:00:00.000Z",
      },
    });
    expect(screen.getByText(/Откройте оплату ещё раз/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Подтвердить" })).toBeDisabled();
  });

  it("allows retrying a trial lesson top-up when its payment version changed", async () => {
    const conflict = {
      isAxiosError: true,
      response: { status: 409, data: { error: "Урок изменился" } },
    };
    const partial = { ...anchor, studentId: null, isPaid: true, price: 1000, receivedAmount: 200 };
    const updated = { ...partial, updatedAt: "2026-12-03T11:00:00.000Z" };
    const save = vi
      .fn()
      .mockRejectedValueOnce(conflict)
      .mockResolvedValueOnce({ receiptId: "saved", affectedLessonIds: [] });
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [paymentReceiptsModel.createReceiptFx, save],
        [lessonsModel.refreshPaidLessonFx, () => updated],
      ],
    });
    await allSettled(paymentWizardModel.lessonPaymentOpened, {
      scope,
      params: { kind: "lesson", lesson: partial, groupStudentId: null },
    });
    renderWizard(scope);
    await userEvent.click(screen.getByRole("button", { name: "Подтвердить" }));
    await screen.findByText(/Текущий урок обновлён/);
    expect(screen.getByRole("button", { name: "Подтвердить" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Подтвердить" }));
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("предлагает остаток каждой выбранной частично оплаченной доли и её отдельный налоговый режим", async () => {
    const extra = {
      ...candidate("partial", 1000),
      receivedAmount: 200,
      refundedAmount: 0,
      remainingAmount: 800,
      isTaxExempt: true,
    };
    const save = vi.fn(() => ({ receiptId: "payment", affectedLessonIds: [] }));
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [paymentReceiptsModel.createReceiptFx, save],
        [
          paymentCandidatesModel.loadCandidatesFx,
          () => ({ lessons: [extra], total: 1, nextCursor: null }),
        ],
      ],
    });
    const partial = {
      ...anchor,
      price: 1000,
      isPaid: true,
      receivedAmount: 700,
      refundedAmount: 0,
    };
    await allSettled(paymentWizardModel.lessonPaymentOpened, {
      scope,
      params: { kind: "lesson", lesson: partial, groupStudentId: "pupil" },
    });
    await allSettled(paymentWizardModel.addLessonsRequested, { scope });
    await allSettled(paymentWizardModel.candidateToggled, { scope, params: extra });
    await allSettled(paymentWizardModel.wizardContinued, { scope, params: "pick" });
    renderWizard(scope);
    expect(screen.getByLabelText("Получено")).toHaveValue("1100");
    const amounts = screen.getAllByRole("textbox", { name: /^Зачтено за / });
    expect(amounts[0]).toHaveValue("300");
    expect(amounts[1]).toHaveValue("800");
    const taxes = screen.getAllByRole("checkbox", { name: /^Без налога за / });
    expect(taxes[0]).not.toBeChecked();
    expect(taxes[1]).toBeChecked();
    await userEvent.click(taxes[0]);
    await userEvent.click(taxes[1]);
    await userEvent.click(screen.getByRole("button", { name: "Назад" }));
    await userEvent.click(screen.getByRole("button", { name: "Назад" }));
    expect(screen.getByRole("checkbox", { name: "Без налога" })).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Добавить уроки" }));
    await userEvent.click(screen.getByRole("button", { name: "Продолжить" }));
    const updatedTaxes = screen.getAllByRole("checkbox", { name: /^Без налога за / });
    expect(updatedTaxes[0]).toBeChecked();
    expect(updatedTaxes[1]).not.toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Сохранить поступление" }));
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        amountKopecks: 110000,
        allocations: [
          {
            lessonId: partial.id,
            expectedUpdatedAt: partial.updatedAt,
            amountKopecks: 30000,
            isTaxExempt: true,
          },
          {
            lessonId: extra.id,
            expectedUpdatedAt: extra.updatedAt,
            amountKopecks: 80000,
            isTaxExempt: false,
          },
        ],
      })
    );
  });

  it("записывает один выбранный из истории частично оплаченный урок как самостоятельное поступление", async () => {
    const partial = {
      ...candidate("partial", 1000),
      receivedAmount: 200,
      remainingAmount: 800,
      isTaxExempt: true,
    };
    const save = vi.fn(() => ({ receiptId: "topup", affectedLessonIds: [] }));
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [paymentStudentsModel.loadPaymentStudentsFx, () => [student("pupil", "Анна")]],
        [
          paymentCandidatesModel.loadCandidatesFx,
          () => ({ lessons: [partial], total: 1, nextCursor: null }),
        ],
        [paymentReceiptsModel.createReceiptFx, save],
      ],
    });
    await allSettled(paymentReceiptsModel.recordDialogOpened, { scope });
    await allSettled(paymentWizardModel.studentChosen, { scope, params: "pupil" });
    await allSettled(paymentWizardModel.wizardContinued, { scope, params: "student" });
    await allSettled(paymentWizardModel.candidateToggled, { scope, params: partial });
    await allSettled(paymentWizardModel.wizardContinued, { scope, params: "pick" });
    renderWizard(scope);
    expect(screen.getByLabelText("Получено")).toHaveValue("800");
    expect(screen.getByRole("checkbox", { name: /^Без налога за / })).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Сохранить поступление" }));
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        standalone: true,
        studentId: "pupil",
        amountKopecks: 80000,
        allocations: [
          { lessonId: partial.id, expectedUpdatedAt: partial.updatedAt, amountKopecks: 80000 },
        ],
      })
    );
  });

  it("сохраняет выбор между порциями и блокирует неточное распределение", async () => {
    const save = vi.fn(() => ({ receiptId: "receipt-1", affectedLessonIds: [] }));
    const first = Array.from({ length: 10 }, (_, index) => candidate(`past-${index}`, 900));
    const last = candidate("older", 1800, "2026-11-15T10:00:00.000Z");
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [
          paymentCandidatesModel.loadCandidatesFx,
          () => ({ lessons: first, total: 11, nextCursor: "next" }),
        ],
        [
          paymentCandidatesModel.loadMoreCandidatesFx,
          () => ({ lessons: [last], total: 11, nextCursor: null }),
        ],
        [paymentReceiptsModel.createReceiptFx, save],
      ],
    });
    const user = userEvent.setup();
    await allSettled(paymentWizardModel.lessonPaymentOpened, {
      scope,
      params: { kind: "lesson", lesson: anchor, groupStudentId: "pupil" },
    });
    renderWizard(scope);

    fireEvent.change(screen.getByLabelText("Получено (₽)"), { target: { value: "3900.01" } });
    screen.getByRole("button", { name: "Добавить уроки" }).focus();
    await user.keyboard("{Enter}");
    expect(save).not.toHaveBeenCalled();
    const firstChoice = (await (await choices()).findAllByRole("checkbox"))[0];
    fireEvent.click(firstChoice);
    fireEvent.click(screen.getByRole("button", { name: "Показать ещё" }));
    const laterChoice = await (await choices()).findByRole("checkbox", { name: /15 ноября/i });
    fireEvent.click(laterChoice);
    expect(firstChoice).toBeChecked();
    expect(screen.getByText("Показано 11 из 11")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Продолжить" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Получено")).toHaveValue("3900.01");
    fireEvent.click(screen.getByRole("button", { name: "Назад" }));
    fireEvent.click((await (await choices()).findAllByRole("checkbox"))[0]);
    fireEvent.click(screen.getByRole("button", { name: "Продолжить" }));
    expect(screen.getByLabelText("Получено")).toHaveValue("3900.01");

    fireEvent.click(screen.getByRole("button", { name: "Назад" }));
    fireEvent.click((await (await choices()).findAllByRole("checkbox"))[0]);
    fireEvent.click(screen.getByRole("button", { name: "Продолжить" }));
    const saveButton = screen.getByRole("button", { name: "Сохранить поступление" });
    expect(saveButton).toBeDisabled();
    expect(screen.getByText(/Осталось распределить/)).toBeVisible();
    const lastShare = screen.getByRole("textbox", { name: /Зачтено за 15 ноября/i });
    fireEvent.change(lastShare, { target: { value: "1800,01" } });
    expect(saveButton).toBeEnabled();

    fireEvent.click(saveButton);
    expect(save).toHaveBeenCalledOnce();
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        amountKopecks: 390001,
        allocations: [
          expect.objectContaining({
            lessonId: "anchor",
            amountKopecks: 120000,
            expectedUpdatedAt: anchor.updatedAt,
          }),
          expect.objectContaining({ lessonId: "older", amountKopecks: 180001 }),
          expect.objectContaining({ lessonId: "past-0", amountKopecks: 90000 }),
        ],
      })
    );
  });

  it("переносит дату и сумму после возврата к обычной отметке", async () => {
    const extra = candidate("other-lesson", 1800);
    const scope = fork({
      handlers: [
        [
          paymentCandidatesModel.loadCandidatesFx,
          () => ({
            lessons: [extra],
            total: 1,
            nextCursor: null,
          }),
        ],
      ],
    });
    await allSettled(paymentWizardModel.lessonPaymentOpened, {
      scope,
      params: { kind: "lesson", lesson: anchor, groupStudentId: "pupil" },
    });
    await allSettled(paymentWizardModel.addLessonsRequested, { scope });
    await allSettled(paymentWizardModel.candidateToggled, { scope, params: extra });
    await allSettled(paymentWizardModel.wizardContinued, { scope, params: "pick" });
    const initial = scope.getState(paymentWizardModel.$draft);
    expect(initial.amount).toBe("3000");

    await allSettled(paymentWizardModel.wizardBackRequested, { scope });
    await allSettled(paymentWizardModel.wizardBackRequested, { scope });
    await allSettled(paymentWizardModel.singleChanged, {
      scope,
      params: { date: "2026-12-01", amount: "2900" },
    });
    await allSettled(paymentWizardModel.addLessonsRequested, { scope });
    await allSettled(paymentWizardModel.wizardContinued, { scope, params: "pick" });

    expect(scope.getState(paymentWizardModel.$draft)).toEqual({
      ...initial,
      date: "2026-12-01",
      amount: "2900",
      amountEdited: true,
    });
    expect(scope.getState(paymentWizardModel.$canContinue)).toBe(false);

    const latest = {
      ...anchor,
      subject: "PHYSICS" as const,
      updatedAt: "2026-12-03T11:00:00.000Z",
    };
    await allSettled(paymentReceiptsModel.receiptLessonRefreshed, { scope, params: latest });
    expect(scope.getState(paymentWizardModel.$anchor)?.updatedAt).toBe(latest.updatedAt);
    expect(scope.getState(paymentWizardModel.$draft)).toMatchObject({
      amount: "2900",
      date: "2026-12-01",
    });
    await allSettled(paymentReceiptsModel.receiptLessonRefreshed, {
      scope,
      params: { ...latest, isPaid: true, updatedAt: "2026-12-03T11:01:00.000Z" },
    });
    await allSettled(paymentWizardModel.wizardBackRequested, { scope });
    await allSettled(paymentWizardModel.wizardBackRequested, { scope });
    expect(scope.getState(paymentWizardModel.$step)).toBe("single");
    expect(scope.getState(paymentWizardModel.$canContinue)).toBe(false);
  });

  it("дожидается полной версии изменённого урока перед объединением оплат", async () => {
    const extra = candidate("other-lesson", 1800);
    const load = vi.fn(() => ({ lessons: [extra], total: 1, nextCursor: null }));
    const taxUpdatedAt = "2026-12-03T11:00:00.000Z";
    let completeRefresh: (lesson: Lesson) => void = () => undefined;
    const refreshed = new Promise<Lesson>((resolve) => {
      completeRefresh = resolve;
    });
    const refresh = vi.fn(() => refreshed);
    const scope = fork({
      handlers: [
        [lessonsModel.refreshPaidLessonFx, refresh],
        [paymentCandidatesModel.loadCandidatesFx, load],
      ],
    });
    const opening = allSettled(paymentWizardModel.lessonPaymentOpened, {
      scope,
      params: {
        kind: "lesson",
        lesson: { ...anchor, isTaxExempt: true, taxUpdatedAt },
        groupStudentId: "pupil",
      },
    });
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledWith(anchor.id));
    expect(scope.getState(paymentWizardModel.$canContinue)).toBe(false);
    scopeBind(paymentWizardModel.addLessonsRequested, { scope })();
    expect(load).not.toHaveBeenCalled();
    expect(scope.getState(paymentWizardModel.$step)).toBe("single");

    const startTime = "2026-12-07T10:00:00.000Z";
    completeRefresh({
      ...anchor,
      startTime,
      endTime: "2026-12-07T11:00:00.000Z",
      price: 1400,
      isTaxExempt: true,
      updatedAt: taxUpdatedAt,
    });
    await opening;
    expect(scope.getState(paymentWizardModel.$anchor)?.updatedAt).toBe(taxUpdatedAt);
    expect(scope.getState(paymentWizardModel.$single)).toEqual({
      date: "2026-12-07",
      amount: "1400",
    });
    await allSettled(paymentWizardModel.addLessonsRequested, { scope });
    expect(load).toHaveBeenCalledWith(
      expect.objectContaining({ query: expect.objectContaining({ reference: startTime }) })
    );
    await allSettled(paymentWizardModel.candidateToggled, { scope, params: extra });
    expect(scope.getState(paymentWizardModel.$canContinue)).toBe(true);
  });

  it("после повтора первой загрузки предлагает ближайший будущий урок", async () => {
    const next = candidate("next", 1200, "2026-12-10T10:00:00.000Z");
    const load = vi.fn(({ query }: CandidateRequest) =>
      query.mode === "after"
        ? { lessons: [next], total: 1, nextCursor: null }
        : { lessons: [], total: 0, nextCursor: null }
    );
    load.mockImplementationOnce(() => {
      throw new Error("Network error");
    });
    const scope = fork({ handlers: [[paymentCandidatesModel.loadCandidatesFx, load]] });
    const user = userEvent.setup();
    await allSettled(paymentWizardModel.lessonPaymentOpened, {
      scope,
      params: { kind: "lesson", lesson: anchor, groupStudentId: "pupil" },
    });
    renderWizard(scope);

    await user.click(screen.getByRole("button", { name: "Добавить уроки" }));
    await user.click(await screen.findByRole("button", { name: "Повторить" }));
    expect(
      await (await choices()).findByRole("checkbox", { name: /10 декабря/ })
    ).toBeInTheDocument();
    expect(load.mock.calls.map(([{ query }]) => query.mode)).toEqual(["before", "before", "after"]);
  });

  it("игнорирует результаты выбора ученика из предыдущего сеанса", async () => {
    let completeInitial: (students: Student[]) => void = () => undefined;
    const pending = new Promise<Student[]>((resolve) => {
      completeInitial = resolve;
    });
    const latest = [student("new", "Анна Волкова")];
    const load = vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(latest);
    const scope = fork({ handlers: [[paymentStudentsModel.loadPaymentStudentsFx, load]] });

    const first = allSettled(paymentReceiptsModel.recordDialogOpened, { scope });
    await vi.waitFor(() => expect(load).toHaveBeenCalledOnce());
    scopeBind(userModel.tutorSessionCleared, { scope })();
    const second = allSettled(paymentReceiptsModel.recordDialogOpened, { scope });
    await vi.waitFor(() => expect(scope.getState(paymentStudentsModel.$students)).toEqual(latest));
    completeInitial([student("old", "Михаил Петров")]);
    await Promise.all([first, second]);

    expect(scope.getState(paymentStudentsModel.$students)).toEqual(latest);
  });

  it("после смены ученика начинает с пустого выбора, отмена сохраняет оплаты", async () => {
    const save = vi.fn();
    const scope = fork({
      handlers: [
        [
          paymentStudentsModel.loadPaymentStudentsFx,
          () => [student("pupil", "Михаил Петров"), student("other", "Анна Волкова")],
        ],
        [
          paymentCandidatesModel.loadCandidatesFx,
          ({ query }: CandidateRequest) => ({
            lessons: [candidate(query.studentId, 1200)],
            total: 1,
            nextCursor: null,
          }),
        ],
        [paymentReceiptsModel.createReceiptFx, save],
      ],
    });
    const user = userEvent.setup();
    await allSettled(paymentReceiptsModel.recordDialogOpened, { scope });
    renderWizard(scope);

    expect(screen.getByRole("dialog", { name: /^Записать поступление$/ })).toBeVisible();
    await user.click(screen.getByRole("combobox", { name: "Ученик" }));
    await user.click(screen.getByRole("option", { name: "Михаил Петров" }));
    await user.click(screen.getByRole("button", { name: "Продолжить" }));
    expect(save).not.toHaveBeenCalled();
    await user.click(await (await choices()).findByRole("checkbox"));
    expect(screen.getByRole("button", { name: "Продолжить" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Назад" }));
    const studentInput = screen.getByRole("combobox", { name: "Ученик" });
    await user.clear(studentInput);
    await user.type(studentInput, "Анна");
    await user.click(screen.getByRole("option", { name: "Анна Волкова" }));
    await user.click(screen.getByRole("button", { name: "Продолжить" }));
    expect(await (await choices()).findByRole("checkbox")).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Продолжить" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Отменить запись поступления" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });
});
