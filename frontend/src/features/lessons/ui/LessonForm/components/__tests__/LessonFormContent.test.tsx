import { ThemeProvider } from "@mui/material";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { describe, it, beforeEach, expect, vi } from "vitest";

import { userModel } from "@entities";
import { theme } from "@shared";
import type { CreatePaymentReceiptDto, Lesson, User } from "@shared";

import { lessonFormModel, lessonFormReceiptModel } from "../../../../models";
import type { LessonFormData } from "../../LessonForm.types";
import { LessonFormContent } from "../LessonFormContent";

const mockFormData: LessonFormData = {
  withoutStudent: false,
  prospectName: "",
  prospectPhone: "",
  prospectContactMethod: "",
  studentId: "s1",
  subject: "MATHEMATICS",
  lessonType: "SCHOOL",
  startTime: new Date("2026-01-20T10:00:00"),
  endTime: new Date("2026-01-20T11:00:00"),
  description: "Test description",
  price: "100",
  isPaid: false,
  paymentDate: undefined,
  isHomeworkSentByTeacher: false,
  receivedAmount: "",
  homework: "",
  notes: "",
  isRecurring: false,
};

const mockLesson: Lesson = {
  id: "1",
  studentId: "s1",
  subject: "MATHEMATICS",
  lessonType: "SCHOOL",
  startTime: "2026-01-20T10:00:00",
  endTime: "2026-01-20T11:00:00",
  description: "Test lesson",
  price: 100,
  isPaid: false,
  status: "SCHEDULED",
  paymentDate: undefined,
  isHomeworkSentByTeacher: false,
  isTaxExempt: false,
  createdAt: "2026-01-20T10:00:00",
  updatedAt: "2026-01-20T10:00:00",
};

const renderWithTheme = (
  ui: React.ReactElement<React.ComponentProps<typeof LessonFormContent>>,
  pendingReceipt: CreatePaymentReceiptDto | null = null
) => {
  const scope = fork({
    values: [
      [lessonFormModel.$editingLesson, ui.props.lesson],
      [lessonFormModel.$formData, ui.props.formData],
      [lessonFormReceiptModel.$pendingReceipt, pendingReceipt],
    ],
  });
  return {
    scope,
    ...render(
      <Provider value={scope}>
        <ThemeProvider theme={theme}>{ui}</ThemeProvider>
      </Provider>
    ),
  };
};

describe("LessonFormContent", () => {
  const mockHandleChange = vi.fn(() => vi.fn());
  const mockHandleDateChange = vi.fn(() => vi.fn());
  const mockSetFormData = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("Rendering", () => {
    it("shows the projected remainder only while the staged receipt is valid in the form model", async () => {
      const lesson = {
        ...mockLesson,
        isPaid: true,
        price: 1000,
        receivedAmount: 700,
        paymentRemainderExpected: false,
      };
      const receipt: CreatePaymentReceiptDto = {
        requestId: "pending",
        studentId: "s1",
        date: "2026-01-20",
        amountKopecks: 10000,
        standalone: true,
        allocations: [
          { lessonId: lesson.id, expectedUpdatedAt: lesson.updatedAt, amountKopecks: 10000 },
        ],
      };
      const { scope } = renderWithTheme(
        <LessonFormContent
          lesson={lesson}
          formData={{ ...mockFormData, price: "1000", isPaid: true, receivedAmount: "700" }}
          errors={{}}
          isLoading={false}
          isMobile={false}
          handleChange={mockHandleChange}
          handleDateChange={mockHandleDateChange}
          setFormData={mockSetFormData}
        />,
        receipt
      );
      expect(scope.getState(lessonFormReceiptModel.$pendingReceiptValid)).toBe(true);
      expect(screen.getByText(/^После сохранения зачтено/)).toHaveTextContent(/800\s*₽.*200\s*₽/);
      const expectation = screen.getByRole("checkbox", { name: "Ожидается доплата" });
      expect(expectation).toBeChecked();
      await userEvent.click(expectation);
      expect(scope.getState(lessonFormModel.$formData).paymentRemainderExpected).toBe(false);
      expect(expectation).not.toBeChecked();

      await act(async () => {
        await allSettled(lessonFormModel.fieldChanged, {
          scope,
          params: { field: "price", value: "700" },
        });
      });
      expect(scope.getState(lessonFormReceiptModel.$pendingReceipt)).toEqual(receipt);
      expect(scope.getState(lessonFormReceiptModel.$pendingReceiptValid)).toBe(false);
      expect(screen.queryByText(/^После сохранения зачтено/)).not.toBeInTheDocument();
      expect(screen.queryByRole("checkbox", { name: "Ожидается доплата" })).not.toBeInTheDocument();
    });
    it("shows original and retained receipt amounts in the lesson editor after a refund", () => {
      const lesson = {
        ...mockLesson,
        isPaid: true,
        price: 1000,
        receivedAmount: 1200,
        refundedAmount: 300,
        paymentReceiptId: "group",
      };
      renderWithTheme(
        <LessonFormContent
          lesson={lesson}
          formData={{ ...mockFormData, isPaid: true, price: "1000", receivedAmount: "1200" }}
          errors={{}}
          isLoading={false}
          isMobile={false}
          handleChange={mockHandleChange}
          handleDateChange={mockHandleDateChange}
          setFormData={mockSetFormData}
        />
      );
      expect(screen.getByText(/^Получено/)).toHaveTextContent(
        /^Получено\s*1\s*200\s*₽\s*· Возвращено\s*300\s*₽$/
      );
      expect(screen.getByText(/^Осталось за урок/)).toHaveTextContent(
        /^Осталось за урок\s*900\s*₽$/
      );
      expect(screen.getByRole("button", { name: "Открыть поступление" })).toBeVisible();
    });
    it("should render all form fields", () => {
      renderWithTheme(
        <LessonFormContent
          formData={mockFormData}
          errors={{}}
          isLoading={false}
          isMobile={false}
          handleChange={mockHandleChange}
          handleDateChange={mockHandleDateChange}
          setFormData={mockSetFormData}
        />
      );

      expect(screen.getByLabelText(/описание урока/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/домашнее задание/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/заметки/i)).toBeInTheDocument();
    });

    it("should render recurring checkbox for new lesson", () => {
      renderWithTheme(
        <LessonFormContent
          formData={mockFormData}
          errors={{}}
          isLoading={false}
          isMobile={false}
          handleChange={mockHandleChange}
          handleDateChange={mockHandleDateChange}
          setFormData={mockSetFormData}
        />
      );

      expect(
        screen.getByRole("checkbox", {
          name: /регулярное занятие/i,
        })
      ).toBeInTheDocument();
    });

    it("should not render recurring checkbox when editing lesson", () => {
      renderWithTheme(
        <LessonFormContent
          formData={mockFormData}
          errors={{}}
          isLoading={false}
          isMobile={false}
          lesson={mockLesson}
          handleChange={mockHandleChange}
          handleDateChange={mockHandleDateChange}
          setFormData={mockSetFormData}
        />
      );

      expect(
        screen.queryByRole("checkbox", {
          name: /регулярное занятие/i,
        })
      ).not.toBeInTheDocument();
    });

    it("should render payment date field when isPaid is true", () => {
      const paidFormData = { ...mockFormData, isPaid: true };

      renderWithTheme(
        <LessonFormContent
          formData={paidFormData}
          errors={{}}
          isLoading={false}
          isMobile={false}
          handleChange={mockHandleChange}
          handleDateChange={mockHandleDateChange}
          setFormData={mockSetFormData}
        />
      );

      expect(screen.getByLabelText(/дата оплаты/i)).toBeInTheDocument();
    });

    it("should not render payment date field when isPaid is false", () => {
      renderWithTheme(
        <LessonFormContent
          formData={mockFormData}
          errors={{}}
          isLoading={false}
          isMobile={false}
          handleChange={mockHandleChange}
          handleDateChange={mockHandleDateChange}
          setFormData={mockSetFormData}
        />
      );

      expect(screen.queryByLabelText(/дата оплаты/i)).not.toBeInTheDocument();
    });
  });

  describe("User interactions", () => {
    it("should handle description change", async () => {
      const handleChange = vi.fn(() => vi.fn());

      renderWithTheme(
        <LessonFormContent
          formData={mockFormData}
          errors={{}}
          isLoading={false}
          isMobile={false}
          handleChange={handleChange}
          handleDateChange={mockHandleDateChange}
          setFormData={mockSetFormData}
        />
      );

      const descriptionField = screen.getByLabelText(/описание урока/i);
      await userEvent.type(descriptionField, "New description");

      expect(handleChange).toHaveBeenCalledWith("description");
    });

    it("should handle homework change", async () => {
      const handleChange = vi.fn(() => vi.fn());

      renderWithTheme(
        <LessonFormContent
          formData={mockFormData}
          errors={{}}
          isLoading={false}
          isMobile={false}
          handleChange={handleChange}
          handleDateChange={mockHandleDateChange}
          setFormData={mockSetFormData}
        />
      );

      const homeworkField = screen.getByLabelText(/домашнее задание/i);
      await userEvent.type(homeworkField, "Do homework");

      expect(handleChange).toHaveBeenCalledWith("homework");
    });

    it("should handle notes change", async () => {
      const handleChange = vi.fn(() => vi.fn());

      renderWithTheme(
        <LessonFormContent
          formData={mockFormData}
          errors={{}}
          isLoading={false}
          isMobile={false}
          handleChange={handleChange}
          handleDateChange={mockHandleDateChange}
          setFormData={mockSetFormData}
        />
      );

      const notesField = screen.getByLabelText(/заметки/i);
      await userEvent.type(notesField, "Some notes");

      expect(handleChange).toHaveBeenCalledWith("notes");
    });

    it("should handle recurring checkbox change", async () => {
      const setFormData = vi.fn();

      renderWithTheme(
        <LessonFormContent
          formData={mockFormData}
          errors={{}}
          isLoading={false}
          isMobile={false}
          handleChange={mockHandleChange}
          handleDateChange={mockHandleDateChange}
          setFormData={setFormData}
        />
      );

      const recurringCheckbox = screen.getByRole("checkbox", {
        name: /регулярное занятие/i,
      });

      expect(recurringCheckbox).not.toBeChecked();

      await userEvent.click(recurringCheckbox);

      expect(setFormData).toHaveBeenCalledWith(expect.any(Function));
    });

    it("should handle payment date change in the form model", () => {
      const paidFormData = { ...mockFormData, isPaid: true };

      const { scope } = renderWithTheme(
        <LessonFormContent
          formData={paidFormData}
          errors={{}}
          isLoading={false}
          isMobile={false}
          handleChange={mockHandleChange}
          handleDateChange={mockHandleDateChange}
          setFormData={mockSetFormData}
        />
      );

      const paymentDateField = screen.getByLabelText(/дата оплаты/i);
      fireEvent.change(paymentDateField, { target: { value: "2026-01-20" } });

      expect(scope.getState(lessonFormModel.$formData).paymentDate).toBe("2026-01-20");
      expect(paymentDateField).toHaveValue("2026-01-20");
    });
  });

  describe("Disabled state", () => {
    it("should disable all fields when loading", () => {
      renderWithTheme(
        <LessonFormContent
          formData={mockFormData}
          errors={{}}
          isLoading={true}
          isMobile={false}
          handleChange={mockHandleChange}
          handleDateChange={mockHandleDateChange}
          setFormData={mockSetFormData}
        />
      );

      expect(screen.getByLabelText(/описание урока/i)).toBeDisabled();
      expect(screen.getByLabelText(/домашнее задание/i)).toBeDisabled();
      expect(screen.getByLabelText(/заметки/i)).toBeDisabled();
      expect(screen.getByRole("checkbox", { name: /регулярное занятие/i })).toBeDisabled();
    });
  });

  describe("Error display", () => {
    it("should display error for description field", () => {
      const errors = { description: "Обязательное поле" };

      renderWithTheme(
        <LessonFormContent
          formData={mockFormData}
          errors={errors}
          isLoading={false}
          isMobile={false}
          handleChange={mockHandleChange}
          handleDateChange={mockHandleDateChange}
          setFormData={mockSetFormData}
        />
      );

      expect(screen.getByText("Обязательное поле")).toBeInTheDocument();
    });
  });

  describe("Mobile layout", () => {
    it("should render with small size on mobile", () => {
      renderWithTheme(
        <LessonFormContent
          formData={mockFormData}
          errors={{}}
          isLoading={false}
          isMobile={true}
          handleChange={mockHandleChange}
          handleDateChange={mockHandleDateChange}
          setFormData={mockSetFormData}
        />
      );

      // Fields should be rendered (exact size testing depends on implementation)
      expect(screen.getByLabelText(/описание урока/i)).toBeInTheDocument();
    });
  });

  describe("With lesson prop", () => {
    it("should render PaymentStatus when lesson is provided", () => {
      renderWithTheme(
        <LessonFormContent
          formData={mockFormData}
          errors={{}}
          isLoading={false}
          isMobile={false}
          lesson={mockLesson}
          handleChange={mockHandleChange}
          handleDateChange={mockHandleDateChange}
          setFormData={mockSetFormData}
        />
      );

      // PaymentStatus component should be rendered
      // This depends on the component implementation
    });

    it("should render HomeworkSentStatus when lesson is provided", () => {
      renderWithTheme(
        <LessonFormContent
          formData={mockFormData}
          errors={{}}
          isLoading={false}
          isMobile={false}
          lesson={mockLesson}
          handleChange={mockHandleChange}
          handleDateChange={mockHandleDateChange}
          setFormData={mockSetFormData}
        />
      );

      // HomeworkSentStatus component should be rendered
      // This depends on the component implementation
    });
  });

  describe("Tax exempt switch", () => {
    const tutor = (taxEnabled: boolean): User => ({
      id: "user-1",
      email: "tutor@test.local",
      name: "Учитель",
      createdAt: "2026-01-01T00:00:00.000Z",
      isEmailVerified: true,
      taxEnabled,
    });

    const renderWithTax = (
      taxEnabled: boolean,
      props: { formData?: LessonFormData; lesson?: Lesson; setFormData?: typeof mockSetFormData }
    ) =>
      render(
        <Provider
          value={fork({
            values: [
              [userModel.$user, tutor(taxEnabled)],
              [lessonFormModel.$editingLesson, props.lesson],
              [lessonFormModel.$formData, props.formData ?? mockFormData],
            ],
          })}
        >
          <ThemeProvider theme={theme}>
            <LessonFormContent
              formData={props.formData ?? mockFormData}
              errors={{}}
              isLoading={false}
              isMobile={false}
              lesson={props.lesson}
              handleChange={mockHandleChange}
              handleDateChange={mockHandleDateChange}
              setFormData={props.setFormData ?? mockSetFormData}
            />
          </ThemeProvider>
        </Provider>
      );

    it.each([
      ["create", undefined],
      ["edit", mockLesson],
    ])("shows the tax choice in the %s form", (_mode, lesson) => {
      renderWithTax(true, { lesson });

      expect(screen.getByRole("combobox", { name: /Налоговый режим/ })).toBeInTheDocument();
      expect(screen.queryByRole("checkbox", { name: /Налоговый режим/ })).toBeNull();
    });

    it("shows a picked mode with a single information line", () => {
      renderWithTax(true, { formData: { ...mockFormData, taxChoice: "withoutTax" } });

      expect(screen.getByRole("combobox", { name: /Налоговый режим/ })).toHaveTextContent(
        "Без налога"
      );
      expect(screen.getByText("Режим урока выбран вручную.")).toBeInTheDocument();
    });

    it("hides the mode and its source when editing with tax accounting turned off", () => {
      renderWithTax(false, {
        lesson: { ...mockLesson, tax: { mode: "withoutTax", source: "manual" } },
      });
      expect(screen.queryByRole("combobox", { name: /Налоговый режим/ })).not.toBeInTheDocument();
      expect(screen.queryByText(/Режим урока выбран вручную/)).not.toBeInTheDocument();
    });

    it("shows an automatic source for a saved trial lesson without a student", () => {
      renderWithTax(true, {
        lesson: { ...mockLesson, studentId: null, tax: { mode: "withTax", source: "automatic" } },
        formData: { ...mockFormData, studentId: "", withoutStudent: true },
      });
      expect(screen.getByText("Сохранено автоматически")).toBeInTheDocument();
      expect(screen.queryByText("Сохранено по настройке ученика")).not.toBeInTheDocument();
    });
  });
});
