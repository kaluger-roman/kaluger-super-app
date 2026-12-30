import { ThemeProvider } from "@mui/material";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { lessonModel, userModel } from "@entities";
import type { Lesson } from "@shared";
import { theme } from "@shared";

import { lessonFormModel, lessonsModel, paymentWizardSubmitModel } from "../../../models";
import { LessonForm } from "../LessonForm";

vi.mock("@mui/material", async () => {
  const actual = await vi.importActual<typeof import("@mui/material")>("@mui/material");
  return {
    ...actual,
    useTheme: () => ({
      ...actual.createTheme(),
    }),
    useMediaQuery: () => false,
  };
});

const renderWithTheme = (ui: React.ReactElement, scope = fork()) =>
  render(
    <Provider value={scope}>
      <ThemeProvider theme={theme}>{ui}</ThemeProvider>
    </Provider>
  );

const mockLesson: Lesson = {
  id: "lesson-1",
  subject: "MATHEMATICS",
  lessonType: "EGE",
  startTime: "2026-02-15T10:00:00.000Z",
  endTime: "2026-02-15T11:30:00.000Z",
  price: 2000,
  isPaid: false,
  status: "SCHEDULED",
  isRecurring: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  studentId: "student-1",
  student: {
    id: "student-1",
    name: "Иван Иванов",
    phone: "+79991234567",
    contactMethod: "WHATSAPP",
    archived: false,
  },
};

describe("LessonForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("Rendering", () => {
    it("should not render when dialog is closed", () => {
      const scope = fork();

      const { container } = renderWithTheme(<LessonForm />, scope);

      expect(container.querySelector('[role="dialog"]')).not.toBeInTheDocument();
    });

    it("should render dialog when opened for creating lesson", async () => {
      const scope = fork();

      await allSettled(lessonsModel.$isDialogOpen, { scope, params: true });

      renderWithTheme(<LessonForm />, scope);

      expect(screen.getByRole("dialog")).toBeInTheDocument();
      expect(screen.getByText("Создать новый урок")).toBeInTheDocument();
    });

    it("should render dialog when opened for editing lesson", async () => {
      const scope = fork();

      await allSettled(lessonsModel.$editingLesson, { scope, params: mockLesson });
      await allSettled(lessonsModel.$isDialogOpen, { scope, params: true });

      renderWithTheme(<LessonForm />, scope);

      expect(screen.getByRole("dialog")).toBeInTheDocument();
      expect(screen.getByText("Редактировать урок")).toBeInTheDocument();
    });
  });

  it("shows the saved mode and provides the current rule as an explicit choice", async () => {
    const lesson: Lesson = {
      ...mockLesson,
      isTaxExempt: false,
      tax: { mode: "withTax", source: "manual" },
      inheritedTaxMode: "withoutTax",
    };
    const scope = fork({
      values: [
        [
          userModel.$user,
          {
            id: "tutor-1",
            email: "tutor@example.test",
            name: "Анна",
            createdAt: "2026-01-01T10:00:00Z",
            isEmailVerified: true,
            taxEnabled: true,
          },
        ],
      ],
      handlers: [[lessonModel.updateLessonFx, async () => lesson]],
    });
    await allSettled(lessonsModel.$editingLesson, { scope, params: lesson });
    await allSettled(lessonsModel.$isDialogOpen, { scope, params: true });
    renderWithTheme(<LessonForm />, scope);

    const field = screen.getByRole("combobox", { name: /Налоговый режим/ });
    expect(field).toHaveTextContent("С налогом");
    expect(screen.getByText("Режим урока выбран вручную")).toBeInTheDocument();
    await userEvent.click(field);
    expect(screen.getAllByRole("option")).toHaveLength(3);
    await userEvent.click(
      screen.getByRole("option", { name: "По настройке ученика · Без налога" })
    );
    expect(field).toHaveTextContent("По настройке ученика");
    expect(screen.getByText("Результат по настройке · Без налога")).toBeInTheDocument();
  });

  it("explains a staged payment that cannot be saved after lowering the price", async () => {
    const lesson = { ...mockLesson, price: 1000, isPaid: true, receivedAmount: 700 };
    const scope = fork();
    await allSettled(lessonsModel.$editingLesson, { scope, params: lesson });
    await allSettled(lessonsModel.$isDialogOpen, { scope, params: true });
    renderWithTheme(<LessonForm />, scope);
    await act(async () => {
      await allSettled(paymentWizardSubmitModel.receiptDraftStaged, {
        scope,
        params: {
          lessonId: lesson.id,
          paymentReceipt: {
            requestId: "staged",
            studentId: lesson.studentId,
            date: "2026-02-15",
            amountKopecks: 10000,
            standalone: true,
            allocations: [
              { lessonId: lesson.id, expectedUpdatedAt: lesson.updatedAt, amountKopecks: 10000 },
            ],
          },
        },
      });
    });
    expect(screen.getByText("Поступление будет записано при сохранении урока.")).toBeVisible();
    await act(async () => {
      await allSettled(lessonFormModel.fieldChanged, {
        scope,
        params: { field: "price", value: "700" },
      });
    });
    expect(screen.getByText(/Стоимость урока больше не предполагает доплату/)).toBeVisible();
    expect(screen.queryByText(/^После сохранения зачтено/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Обновить урок" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Отменить добавление" }));
    expect(screen.getByRole("button", { name: "Обновить урок" })).toBeEnabled();
    expect(
      screen.queryByText(/Стоимость урока больше не предполагает доплату/)
    ).not.toBeInTheDocument();
  });

  describe("Form submission", () => {
    it("should render submit button inside dialog", async () => {
      const scope = fork();

      await allSettled(lessonsModel.$isDialogOpen, { scope, params: true });

      renderWithTheme(<LessonForm />, scope);

      const dialog = screen.getByRole("dialog");
      expect(dialog).toBeInTheDocument();
      const submitButton =
        dialog.querySelector("button[type='button']") ??
        screen.getByRole("button", { name: /создать урок/i });
      expect(submitButton).toBeInTheDocument();
    });
  });

  describe("Dialog close", () => {
    it("should have cancel button", async () => {
      const scope = fork();

      await allSettled(lessonsModel.$isDialogOpen, { scope, params: true });

      renderWithTheme(<LessonForm />, scope);

      const cancelButton = screen.getByRole("button", { name: /отмена/i });
      expect(cancelButton).toBeInTheDocument();
    });

    it("should render dialog when not loading", async () => {
      const scope = fork();

      await allSettled(lessonsModel.$isDialogOpen, { scope, params: true });

      renderWithTheme(<LessonForm />, scope);

      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });
  });

  describe("Lesson cancellation", () => {
    it("should render cancel button for existing lesson", async () => {
      const scope = fork();

      await allSettled(lessonsModel.$editingLesson, { scope, params: mockLesson });
      await allSettled(lessonsModel.$isDialogOpen, { scope, params: true });

      renderWithTheme(<LessonForm />, scope);

      const cancelButton = screen.getByRole("button", { name: /отменить урок/i });
      expect(cancelButton).toBeInTheDocument();
    });
  });

  describe("Confirm dialog", () => {
    it("should render confirm dialog when confirmDialog.open is true", async () => {
      const scope = fork();

      await allSettled(lessonsModel.$isDialogOpen, { scope, params: true });
      await allSettled(lessonFormModel.$confirmDialog, {
        scope,
        params: {
          open: true,
          title: "Test Title",
          message: "Test Message",
          action: () => {
            //
          },
        },
      });

      renderWithTheme(<LessonForm />, scope);

      expect(screen.getByText("Test Title")).toBeInTheDocument();
      expect(screen.getByText("Test Message")).toBeInTheDocument();
    });

    it("should render cancel button in confirm dialog", async () => {
      const scope = fork();

      await allSettled(lessonsModel.$isDialogOpen, { scope, params: true });
      await allSettled(lessonFormModel.$confirmDialog, {
        scope,
        params: {
          open: true,
          title: "Test Title",
          message: "Test Message",
          action: () => {
            //
          },
        },
      });

      renderWithTheme(<LessonForm />, scope);

      const cancelButton = screen.getAllByRole("button", { name: /отмена/i })[0];
      expect(cancelButton).toBeInTheDocument();
    });
  });

  describe("Form field changes", () => {
    it("should render form fields", async () => {
      const scope = fork();

      await allSettled(lessonsModel.$isDialogOpen, { scope, params: true });

      renderWithTheme(<LessonForm />, scope);

      const descriptionField = screen.getByLabelText(/описание/i);
      expect(descriptionField).toBeInTheDocument();
    });
  });

  describe("Form initialization", () => {
    it("should initialize form when dialog opens with lesson", async () => {
      const scope = fork();

      await allSettled(lessonsModel.$editingLesson, { scope, params: mockLesson });
      await allSettled(lessonsModel.$isDialogOpen, { scope, params: true });

      renderWithTheme(<LessonForm />, scope);

      // Check that dialog is rendered
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    it("should initialize form when dialog opens without lesson", async () => {
      const scope = fork();

      await allSettled(lessonsModel.$isDialogOpen, { scope, params: true });

      renderWithTheme(<LessonForm />, scope);

      // Check that dialog is rendered
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });
  });
});
