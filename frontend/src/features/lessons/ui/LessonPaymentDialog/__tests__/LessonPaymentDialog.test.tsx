import { ThemeProvider } from "@mui/material";
import { AdapterDateFns } from "@mui/x-date-pickers/AdapterDateFns";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { allSettled, fork, scopeBind } from "effector";
import { Provider } from "effector-react";
import { describe, expect, it, vi } from "vitest";

import { userModel } from "@entities";
import { lessonListLoadHandlers } from "@entities/lesson/testSeams.helpers";
import { theme } from "@shared";
import type { Lesson, PaymentCandidate, Student } from "@shared";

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
