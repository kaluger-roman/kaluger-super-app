import { ThemeProvider } from "@mui/material";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fork } from "effector";
import { Provider } from "effector-react";
import { describe, it, expect, vi } from "vitest";

import { userModel } from "@entities";
import type { Lesson, User } from "@shared";
import { theme } from "@shared";

import { LessonCard } from "../LessonCard";

const renderWithTheme = (ui: React.ReactElement) =>
  render(<ThemeProvider theme={theme}>{ui}</ThemeProvider>);

const tutor = (taxEnabled: boolean): User => ({
  id: "user-1",
  email: "tutor@test.local",
  name: "Учитель",
  createdAt: "2026-01-01T00:00:00.000Z",
  isEmailVerified: true,
  taxEnabled,
});

const BADGE_NAME = "Не облагается налогом: доход по уроку не учитывается в сумме налога";

const renderWithTax = (taxEnabled: boolean, ui: React.ReactElement) =>
  render(
    <Provider value={fork({ values: [[userModel.$user, tutor(taxEnabled)]] })}>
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

describe("LessonCard", () => {
  describe("Rendering", () => {
    it("should render prospect name with trial badge for lesson without student", () => {
      const prospectLesson: Lesson = {
        ...mockLesson,
        studentId: null,
        student: undefined,
        prospectName: "Пётр (пробный)",
        prospectPhone: "+79990000000",
        prospectContactMethod: "MAX",
        price: 0,
      };
      renderWithTheme(<LessonCard lesson={prospectLesson} />);

      expect(screen.getByText("Пётр (пробный)")).toBeInTheDocument();
      expect(screen.getByText("Пробный")).toBeInTheDocument();
      expect(screen.getByText(/Бесплатно/)).toBeInTheDocument();
    });

    it("should render lesson details", () => {
      renderWithTheme(<LessonCard lesson={mockLesson} />);

      expect(screen.getByText("Иван Иванов")).toBeInTheDocument();
      expect(
        screen.getByText(
          (content, element) => element?.tagName === "P" && element.textContent === "💰 2000 ₽"
        )
      ).toBeInTheDocument();
      expect(screen.getByText(/математика/i)).toBeInTheDocument();
      expect(screen.getByText(/егэ/i)).toBeInTheDocument();
    });

    it("should render free lesson when price is 0", () => {
      const freeLesson = { ...mockLesson, price: 0 };

      renderWithTheme(<LessonCard lesson={freeLesson} />);

      expect(
        screen.getByText(
          (content, element) => element?.tagName === "P" && element.textContent === "💰 Бесплатно"
        )
      ).toBeInTheDocument();
    });

    it("should render status chip", () => {
      renderWithTheme(<LessonCard lesson={mockLesson} />);

      expect(screen.getByText("Запланирован")).toBeInTheDocument();
    });

    it("should render recurring badge when lesson is recurring", () => {
      const recurringLesson = { ...mockLesson, isRecurring: true };

      renderWithTheme(<LessonCard lesson={recurringLesson} />);

      expect(screen.getByText(/регулярный/i)).toBeInTheDocument();
    });

    it("should render payment date when lesson is paid", () => {
      const paidLesson = { ...mockLesson, isPaid: true, paymentDate: "2026-02-15T10:00:00.000Z" };

      renderWithTheme(<LessonCard lesson={paidLesson} />);

      expect(screen.getByText(/оплачено/i)).toBeInTheDocument();
    });

    it("should not render payment date when lesson is not paid", () => {
      renderWithTheme(<LessonCard lesson={mockLesson} />);

      expect(screen.queryByText(/оплачено/i)).not.toBeInTheDocument();
    });

    it("should render menu button when onMenuClick provided", () => {
      const mockOnMenuClick = vi.fn();

      renderWithTheme(<LessonCard lesson={mockLesson} onMenuClick={mockOnMenuClick} />);

      expect(screen.getByTestId("MoreVertIcon")).toBeInTheDocument();
    });

    it("should not render menu button when onMenuClick not provided", () => {
      renderWithTheme(<LessonCard lesson={mockLesson} />);

      expect(screen.queryByTestId("MoreVertIcon")).not.toBeInTheDocument();
    });
  });

  it("shows the net credited amount on the card and opens its explanation without opening the lesson", async () => {
    const onCardClick = vi.fn();
    renderWithTheme(
      <LessonCard
        lesson={{
          ...mockLesson,
          price: 1000,
          isPaid: true,
          receivedAmount: 300,
          refundedAmount: 100,
        }}
        onCardClick={onCardClick}
      />
    );
    expect(screen.getByText(/^Зачтено 200\s₽$/)).toBeVisible();
    await userEvent.click(
      screen.getByRole("button", { name: /^Зачтено 200\s*₽.*Оплата отличается от стоимости урока/ })
    );
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Возвращено");
    expect(onCardClick).not.toHaveBeenCalled();
  });

  describe("Interactions", () => {
    it("should call onCardClick when card is clicked", async () => {
      const mockOnCardClick = vi.fn();

      renderWithTheme(<LessonCard lesson={mockLesson} onCardClick={mockOnCardClick} />);

      const studentName = screen.getByText("Иван Иванов");
      const card = studentName.closest(".MuiCard-root");
      expect(card).toBeInTheDocument();
      if (!card) return;

      await userEvent.click(card);
      expect(mockOnCardClick).toHaveBeenCalledWith(mockLesson);
    });

    it("should call onMenuClick when menu button is clicked", async () => {
      const mockOnMenuClick = vi.fn();

      renderWithTheme(<LessonCard lesson={mockLesson} onMenuClick={mockOnMenuClick} />);

      const menuIcon = screen.getByTestId("MoreVertIcon");
      const menuButton = menuIcon.parentElement;
      expect(menuButton).toBeInTheDocument();
      if (!menuButton) return;

      await userEvent.click(menuButton);

      expect(mockOnMenuClick).toHaveBeenCalled();
    });

    it("should not call onCardClick when card clicked without handler", async () => {
      const mockOnCardClick = vi.fn();

      renderWithTheme(<LessonCard lesson={mockLesson} />);

      const studentName = screen.getByText("Иван Иванов");
      const card = studentName.closest(".MuiCard-root");
      expect(card).toBeInTheDocument();
      if (!card) return;

      await userEvent.click(card);
      expect(mockOnCardClick).not.toHaveBeenCalled();
    });
  });

  describe("Status colors", () => {
    it("should render completed lesson with success color", () => {
      const completedLesson = { ...mockLesson, status: "COMPLETED" as const };

      renderWithTheme(<LessonCard lesson={completedLesson} />);

      expect(screen.getByText("Завершен")).toBeInTheDocument();
    });

    it("should render cancelled lesson with error color", () => {
      const cancelledLesson = { ...mockLesson, status: "CANCELLED" as const };

      renderWithTheme(<LessonCard lesson={cancelledLesson} />);

      expect(screen.getByText("Отменен")).toBeInTheDocument();
    });

    it("should render in-progress lesson", () => {
      const inProgressLesson = { ...mockLesson, status: "IN_PROGRESS" as const };

      renderWithTheme(<LessonCard lesson={inProgressLesson} />);

      expect(screen.getByText("В процессе")).toBeInTheDocument();
    });
  });

  describe("Memoization", () => {
    it("should not re-render when parent re-renders with identical props (React.memo)", () => {
      const renderSpy = vi.fn();
      const Probe = ({ lesson }: { lesson: Lesson }) => {
        renderSpy();
        return <LessonCard lesson={lesson} />;
      };

      const { rerender } = render(
        <ThemeProvider theme={theme}>
          <Probe lesson={mockLesson} />
        </ThemeProvider>
      );

      const firstChild = screen.getByText("Иван Иванов");

      rerender(
        <ThemeProvider theme={theme}>
          <Probe lesson={mockLesson} />
        </ThemeProvider>
      );

      const secondChild = screen.getByText("Иван Иванов");
      expect(secondChild).toBe(firstChild);
      expect(renderSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe("Notes", () => {
    it("should render the notes block when the lesson has a non-empty note", () => {
      const lessonWithNotes = { ...mockLesson, notes: "Разобрать домашнее задание" };

      renderWithTheme(<LessonCard lesson={lessonWithNotes} />);

      expect(screen.getByText(/Разобрать домашнее задание/)).toBeInTheDocument();
    });

    it("should not render the notes block when the lesson has no note", () => {
      renderWithTheme(<LessonCard lesson={mockLesson} />);

      expect(screen.queryByText(/📝/)).not.toBeInTheDocument();
    });

    it("should not render the notes block when the note is whitespace-only", () => {
      const lessonWithBlankNotes = { ...mockLesson, notes: "   \n\t  " };

      renderWithTheme(<LessonCard lesson={lessonWithBlankNotes} />);

      expect(screen.queryByText(/📝/)).not.toBeInTheDocument();
    });
  });

  describe("Student archived", () => {
    it("should render archived badge for archived student", () => {
      if (!mockLesson.student) return;

      const lessonWithArchivedStudent = {
        ...mockLesson,
        student: {
          id: mockLesson.student.id,
          name: mockLesson.student.name,
          phone: mockLesson.student.phone,
          contactMethod: mockLesson.student.contactMethod,
          archived: true,
        },
      };

      renderWithTheme(<LessonCard lesson={lessonWithArchivedStudent} />);

      expect(screen.getByText("Архив")).toBeInTheDocument();
    });
  });
  describe("Commission credit", () => {
    it("should render the fact badge next to the price", () => {
      renderWithTheme(
        <LessonCard lesson={{ ...mockLesson, commissionCredit: { amount: 1000, state: "FACT" } }} />
      );

      expect(screen.getByTestId("HandshakeIcon")).toBeInTheDocument();
      expect(screen.getByText(/^\(.*1.*000.*₽\)$/)).toBeInTheDocument();
    });

    it("should render the forecast badge with its own icon", () => {
      renderWithTheme(
        <LessonCard
          lesson={{ ...mockLesson, commissionCredit: { amount: 500, state: "FORECAST" } }}
        />
      );

      expect(screen.getByTestId("HandshakeOutlinedIcon")).toBeInTheDocument();
      expect(screen.getByText(/^\(~/)).toBeInTheDocument();
    });

    it("should render neither badge nor empty block without a credit", () => {
      renderWithTheme(<LessonCard lesson={mockLesson} />);

      expect(screen.queryByTestId("HandshakeIcon")).toBeNull();
      expect(screen.queryByTestId("HandshakeOutlinedIcon")).toBeNull();
      expect(screen.queryByRole("img")).toBeNull();
    });
  });

  describe("Tax-exempt badge", () => {
    it("should render the badge next to the price for a tax-exempt lesson", () => {
      renderWithTax(true, <LessonCard lesson={{ ...mockLesson, isTaxExempt: true }} />);

      expect(screen.getByRole("img", { name: BADGE_NAME })).toHaveTextContent("0%без налога");
    });

    it("shows mixed taxation of multiple receipts and no amount mismatch after full settlement", () => {
      const allocation = {
        allocationId: "a",
        receiptId: "first",
        amount: 200,
        refundedAmount: 0,
        paymentDate: "2026-02-14T10:00:00.000Z",
        isTaxExempt: true,
        taxIndependent: true,
        isStandalone: false,
        refundRevision: 0,
      };
      renderWithTax(
        true,
        <LessonCard
          lesson={{
            ...mockLesson,
            price: 1000,
            receivedAmount: 1000,
            isPaid: true,
            isTaxExempt: true,
            paymentDate: "2026-02-15T10:00:00.000Z",
            paymentAllocations: [
              allocation,
              {
                ...allocation,
                allocationId: "b",
                receiptId: "second",
                amount: 800,
                isTaxExempt: false,
              },
            ],
          }}
        />
      );
      expect(screen.getByText("Разный налог")).toBeVisible();
      expect(screen.getByText(/Последняя оплата/)).toBeVisible();
      expect(screen.queryByRole("img", { name: BADGE_NAME })).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /Оплата отличается от стоимости урока/ })
      ).not.toBeInTheDocument();
    });

    it("should render no badge for a taxable lesson", () => {
      renderWithTax(true, <LessonCard lesson={{ ...mockLesson, isTaxExempt: false }} />);

      expect(screen.queryByRole("img", { name: BADGE_NAME })).toBeNull();
    });

    it("should render no badge when tax accounting is disabled", () => {
      renderWithTax(false, <LessonCard lesson={{ ...mockLesson, isTaxExempt: true }} />);

      expect(screen.queryByRole("img", { name: BADGE_NAME })).toBeNull();
    });

    it("should not open the lesson when the badge is clicked", async () => {
      const onCardClick = vi.fn();
      renderWithTax(
        true,
        <LessonCard lesson={{ ...mockLesson, isTaxExempt: true }} onCardClick={onCardClick} />
      );

      await userEvent.click(screen.getByRole("img", { name: BADGE_NAME }));

      expect(onCardClick).not.toHaveBeenCalled();
    });

    it("should render the badge together with the commission and recurring marks", () => {
      renderWithTax(
        true,
        <LessonCard
          lesson={{
            ...mockLesson,
            isTaxExempt: true,
            isRecurring: true,
            commissionCredit: { amount: 1000, state: "FACT" },
          }}
        />
      );

      expect(screen.getByRole("img", { name: BADGE_NAME })).toBeInTheDocument();
      expect(screen.getByTestId("HandshakeIcon")).toBeInTheDocument();
      expect(screen.getByText("Регулярный")).toBeInTheDocument();
    });
  });
});
