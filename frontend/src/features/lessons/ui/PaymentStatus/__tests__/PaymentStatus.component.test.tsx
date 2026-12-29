import { ThemeProvider } from "@mui/material";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createWatch, fork } from "effector";
import { Provider } from "effector-react";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { lessonModel } from "@entities";
import { lessonListLoadHandlers } from "@entities/lesson/testSeams.helpers";
import type { Lesson } from "@shared";
import { notificationsModel, theme } from "@shared";

import { lessonPaymentChanged } from "../../../models/lessonActions.model";
import { LessonPaymentDialog } from "../../LessonPaymentDialog";
import { PaymentStatus } from "../PaymentStatus";
import * as paymentStatusModel from "../PaymentStatus.model";

const renderWithTheme = (ui: React.ReactElement, scope = fork()) =>
  render(
    <Provider value={scope}>
      <ThemeProvider theme={theme}>
        {ui}
        <LessonPaymentDialog />
      </ThemeProvider>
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

// Confirming the dialog updates the lesson, and the lessons page then reloads its list.
const createLessonUpdateScope = () =>
  fork({
    handlers: [
      ...lessonListLoadHandlers(),
      [lessonModel.updateLessonFx, () => Promise.resolve(mockLesson)],
    ],
  });

describe("PaymentStatus Component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("Rendering", () => {
    it("should render switch for unpaid lesson", () => {
      const scope = fork();

      renderWithTheme(<PaymentStatus lesson={mockLesson} />, scope);

      expect(screen.getByRole("checkbox")).toBeInTheDocument();
      expect(screen.getByRole("checkbox")).not.toBeChecked();
    });

    it("should render switch for paid lesson", () => {
      const scope = fork();
      const paidLesson = { ...mockLesson, isPaid: true, paymentDate: "2026-02-15T10:00:00.000Z" };

      renderWithTheme(<PaymentStatus lesson={paidLesson} />, scope);

      expect(screen.getByRole("checkbox")).toBeInTheDocument();
      expect(screen.getByRole("checkbox")).toBeChecked();
    });

    it("should not render for lesson without price", () => {
      const scope = fork();
      const freeLesson = { ...mockLesson, price: undefined };

      const { container } = renderWithTheme(<PaymentStatus lesson={freeLesson} />, scope);

      expect(container).toBeEmptyDOMElement();
    });

    it("should not render for cancelled lesson", () => {
      const scope = fork();
      const cancelledLesson = { ...mockLesson, status: "CANCELLED" as const };

      const { container } = renderWithTheme(<PaymentStatus lesson={cancelledLesson} />, scope);

      expect(container).toBeEmptyDOMElement();
    });

    it("should render label when showLabel is true", () => {
      const scope = fork();

      renderWithTheme(<PaymentStatus lesson={mockLesson} showLabel={true} />, scope);

      expect(screen.getByText(/оплачено/i)).toBeInTheDocument();
    });

    it("should not render label when showLabel is false", () => {
      const scope = fork();

      renderWithTheme(<PaymentStatus lesson={mockLesson} showLabel={false} />, scope);

      expect(screen.queryByText(/оплачено/i)).not.toBeInTheDocument();
    });

    it("should render small size switch", () => {
      const scope = fork();

      renderWithTheme(<PaymentStatus lesson={mockLesson} size="small" />, scope);

      const switchControl = screen.getByRole("checkbox");
      expect(switchControl).toBeInTheDocument();
    });
  });

  describe("Interactions", () => {
    it("should render switch for toggle interaction", async () => {
      const scope = fork();

      renderWithTheme(<PaymentStatus lesson={mockLesson} />, scope);

      const switchControl = screen.getByRole("checkbox");
      expect(switchControl).toBeInTheDocument();
    });

    it("should render confirmation dialog when open", async () => {
      const scope = fork();

      renderWithTheme(<PaymentStatus lesson={mockLesson} />, scope);

      await userEvent.click(screen.getByRole("checkbox"));
      expect(screen.getByText(/отметить как оплачено/i)).toBeInTheDocument();
    });

    it("confirms a single payment after clearing its date", async () => {
      const onPaymentChange = vi.fn();
      renderWithTheme(<PaymentStatus lesson={mockLesson} onPaymentChange={onPaymentChange} />);

      await userEvent.click(screen.getByRole("checkbox"));
      fireEvent.change(screen.getByLabelText("Дата оплаты"), { target: { value: "" } });
      await userEvent.click(screen.getByRole("button", { name: "Подтвердить" }));

      expect(onPaymentChange).toHaveBeenCalledWith(mockLesson.id, true, "", mockLesson.price);
    });

    it("should call confirm action when confirmed", async () => {
      const scope = fork();
      const mockOnPaymentChange = vi.fn();

      renderWithTheme(
        <PaymentStatus lesson={mockLesson} onPaymentChange={mockOnPaymentChange} />,
        scope
      );

      await userEvent.click(screen.getByRole("checkbox"));
      const confirmButton = screen.getByRole("button", { name: /подтвердить/i });
      await userEvent.click(confirmButton);

      expect(mockOnPaymentChange).toHaveBeenCalledWith(
        mockLesson.id,
        true,
        expect.any(String),
        2000
      );
    });

    it("should render cancel button in dialog", async () => {
      const scope = fork();

      renderWithTheme(<PaymentStatus lesson={mockLesson} />, scope);

      await userEvent.click(screen.getByRole("checkbox"));
      const cancelButton = screen.getByRole("button", { name: /отмена/i });
      expect(cancelButton).toBeInTheDocument();
    });

    it("should stop event propagation on click", async () => {
      const scope = fork();
      const parentClickHandler = vi.fn();

      const { container } = renderWithTheme(
        <div onClick={parentClickHandler}>
          <PaymentStatus lesson={mockLesson} />
        </div>,
        scope
      );

      const label = container.querySelector("label");
      expect(label).toBeInTheDocument();
      if (!label) return;

      await userEvent.click(label);
      expect(parentClickHandler).not.toHaveBeenCalled();
    });
  });

  describe("Payment date", () => {
    it("should allow setting payment date in dialog", async () => {
      const scope = fork();

      renderWithTheme(<PaymentStatus lesson={mockLesson} />, scope);

      await userEvent.click(screen.getByRole("checkbox"));
      const dateField = screen.getByLabelText(/дата оплаты/i);
      expect(dateField).toBeInTheDocument();
    });

    it("should show payment date for paid lesson", () => {
      const scope = fork();
      const paidLesson = {
        ...mockLesson,
        isPaid: true,
        paymentDate: "2026-02-15T10:00:00.000Z",
      };

      renderWithTheme(<PaymentStatus lesson={paidLesson} />, scope);

      expect(screen.getByRole("checkbox")).toBeChecked();
    });
  });

  describe("Custom callback", () => {
    it("should use custom onPaymentChange when provided", async () => {
      const scope = fork();
      const mockOnPaymentChange = vi.fn();

      renderWithTheme(
        <PaymentStatus
          lesson={{ ...mockLesson, isPaid: true, receivedAmount: 2000 }}
          onPaymentChange={mockOnPaymentChange}
        />,
        scope
      );

      await userEvent.click(screen.getByRole("checkbox"));
      const confirmButton = screen.getByRole("button", { name: /подтвердить/i });
      await userEvent.click(confirmButton);

      expect(mockOnPaymentChange).toHaveBeenCalledWith(mockLesson.id, false, undefined, undefined);
    });
  });

  describe("Received amount", () => {
    const capturePayments = (scope: ReturnType<typeof fork>) => {
      const payloads: unknown[] = [];
      createWatch({ unit: lessonPaymentChanged, scope, fn: (payload) => payloads.push(payload) });
      return payloads;
    };

    const toggleSwitch = () => userEvent.click(screen.getByRole("checkbox"));

    it("should show the payment date and the price as the received amount", async () => {
      renderWithTheme(<PaymentStatus lesson={mockLesson} />, fork());

      await toggleSwitch();

      expect(screen.getByLabelText(/дата оплаты/i)).toHaveValue("2026-02-15");
      expect(screen.getByLabelText(/получено/i)).toHaveValue(2000);
    });

    it("should send the edited received amount on confirm", async () => {
      const scope = createLessonUpdateScope();
      const payloads = capturePayments(scope);
      renderWithTheme(<PaymentStatus lesson={mockLesson} />, scope);

      await toggleSwitch();
      const amountInput = screen.getByLabelText(/получено/i);
      await userEvent.clear(amountInput);
      await userEvent.type(amountInput, "1800");
      await userEvent.click(screen.getByRole("button", { name: /подтвердить/i }));

      expect(payloads).toEqual([
        {
          lessonId: "lesson-1",
          isPaid: true,
          paymentDate: "2026-02-15",
          receivedAmount: 1800,
          expectedPaymentUpdatedAt: mockLesson.updatedAt,
        },
      ]);
      expect(scope.getState(paymentStatusModel.$isOpen)).toBe(false);
    });

    it("should block confirm and Enter while the amount is empty", async () => {
      const scope = fork();
      const payloads = capturePayments(scope);
      renderWithTheme(<PaymentStatus lesson={mockLesson} />, scope);

      await toggleSwitch();
      await userEvent.clear(screen.getByLabelText(/получено/i));

      expect(screen.getByText("Укажите полученную сумму")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /подтвердить/i })).toBeDisabled();
      await userEvent.type(screen.getByRole("dialog"), "{Enter}");
      expect(payloads).toEqual([]);
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    it("should not show the amount field when removing the payment", async () => {
      const scope = createLessonUpdateScope();
      const payloads = capturePayments(scope);
      renderWithTheme(
        <PaymentStatus lesson={{ ...mockLesson, isPaid: true, receivedAmount: 1800 }} />,
        scope
      );

      await toggleSwitch();

      expect(screen.queryByLabelText(/получено/i)).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: /подтвердить/i }));
      expect(payloads).toEqual([
        {
          lessonId: "lesson-1",
          isPaid: false,
          paymentDate: undefined,
          receivedAmount: undefined,
          expectedPaymentUpdatedAt: mockLesson.updatedAt,
        },
      ]);
    });

    it("keeps the version of the payment confirmed in the open dialog", async () => {
      const scope = createLessonUpdateScope();
      const payments = capturePayments(scope);
      const lesson = { ...mockLesson, isPaid: true, receivedAmount: 700 };
      const status = (value: Lesson) => (
        <Provider value={scope}>
          <ThemeProvider theme={theme}>
            <PaymentStatus lesson={value} />
            <LessonPaymentDialog />
          </ThemeProvider>
        </Provider>
      );
      const { rerender } = render(status(lesson));
      await toggleSwitch();
      rerender(status({ ...lesson, receivedAmount: 800, updatedAt: "2026-01-02T00:00:00.000Z" }));
      await userEvent.click(screen.getByRole("button", { name: /подтвердить/i }));
      expect(payments).toEqual([
        {
          lessonId: lesson.id,
          isPaid: false,
          paymentDate: undefined,
          receivedAmount: undefined,
          expectedPaymentUpdatedAt: lesson.updatedAt,
        },
      ]);
    });

    it("requires a new confirmation when an edited lesson's payment changes", async () => {
      const scope = fork();
      const onPaymentChange = vi.fn();
      const notify = vi.fn();
      createWatch({ unit: notificationsModel.showWarningEvent, scope, fn: notify });
      const lesson = { ...mockLesson, isPaid: true, receivedAmount: 700 };
      const status = (value: Lesson) => (
        <Provider value={scope}>
          <ThemeProvider theme={theme}>
            <PaymentStatus lesson={value} onPaymentChange={onPaymentChange} />
          </ThemeProvider>
        </Provider>
      );

      const { rerender } = render(status(lesson));
      await toggleSwitch();
      rerender(status({ ...lesson, receivedAmount: 800, updatedAt: "2026-01-02T00:00:00.000Z" }));
      await userEvent.click(screen.getByRole("button", { name: /подтвердить/i }));

      expect(onPaymentChange).not.toHaveBeenCalled();
      expect(notify).toHaveBeenCalledExactlyOnceWith(
        "Оплата урока изменилась. Проверьте сумму и подтвердите ещё раз."
      );

      await userEvent.click(await screen.findByRole("checkbox"));
      await userEvent.click(screen.getByRole("button", { name: /подтвердить/i }));
      expect(onPaymentChange).toHaveBeenCalledExactlyOnceWith(
        lesson.id,
        false,
        undefined,
        undefined
      );
    });

    it("should pass the received amount to onPaymentChange as the fourth argument", async () => {
      const onPaymentChange = vi.fn();
      renderWithTheme(
        <PaymentStatus lesson={{ ...mockLesson, price: 2500 }} onPaymentChange={onPaymentChange} />,
        fork()
      );

      await toggleSwitch();
      await userEvent.click(screen.getByRole("button", { name: /подтвердить/i }));

      expect(onPaymentChange).toHaveBeenCalledWith("lesson-1", true, "2026-02-15", 2500);
    });
  });
});
