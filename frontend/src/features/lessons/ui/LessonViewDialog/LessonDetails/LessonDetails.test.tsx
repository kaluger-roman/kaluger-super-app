import { ThemeProvider } from "@mui/material";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { beforeEach, describe, it, expect, vi } from "vitest";

import { userModel } from "@entities";
import { getLessonCalls } from "@entities/callRecord/api";
import { theme } from "@shared";
import type { Lesson, User } from "@shared";

import { LessonDetails } from "./LessonDetails";
import { paymentRefundsModel } from "../../../models";
import { groupPayment } from "../../../models/__tests__/refundFixtures";

vi.mock("@entities/callRecord/api", () => ({
  getCallHistory: vi.fn(),
  getLessonCalls: vi.fn(),
}));

const mockedGetLessonCalls = vi.mocked(getLessonCalls);

const renderDetails = async (lesson: Lesson, scope = fork()) => {
  render(
    <Provider value={scope}>
      <ThemeProvider theme={theme}>
        <LessonDetails lesson={lesson} />
      </ThemeProvider>
    </Provider>
  );

  await act(() => allSettled(scope));
};

describe("LessonDetails", () => {
  beforeEach(() => {
    mockedGetLessonCalls.mockReset();
    mockedGetLessonCalls.mockResolvedValue([]);
  });

  const mockLesson: Lesson = {
    id: "1",
    subject: "PHYSICS",
    lessonType: "EGE",
    description: "Test description",
    startTime: "2026-01-15T10:00:00.000Z",
    endTime: "2026-01-15T11:00:00.000Z",
    price: 1500,
    isPaid: false,
    status: "SCHEDULED",
    homework: "Do exercises 1-10",
    notes: "Important notes",
    studentId: "student-1",
    student: {
      archived: false,
      id: "student-1",
      name: "Иван Иванов",
      phone: "+79991234567",
      contactMethod: "WHATSAPP",
    },
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  it("should render student name", async () => {
    await renderDetails(mockLesson);
    expect(screen.getByText("👤")).toBeInTheDocument();
    expect(screen.getByText("Иван Иванов")).toBeInTheDocument();
  });

  it("should render subject and lesson type", async () => {
    await renderDetails(mockLesson);
    expect(screen.getByText(/Физика.*ЕГЭ/)).toBeInTheDocument();
  });

  it("should render price when provided", async () => {
    await renderDetails(mockLesson);
    expect(screen.getByText(/1500 ₽/)).toBeInTheDocument();
  });

  it("should render free when no price", async () => {
    const lessonWithoutPrice = { ...mockLesson, price: undefined };
    await renderDetails(lessonWithoutPrice);
    expect(screen.getByText(/Бесплатно/)).toBeInTheDocument();
  });

  it("should render start time", async () => {
    await renderDetails(mockLesson);
    expect(screen.getByText(/Начало:/)).toBeInTheDocument();
  });

  it("should render end time", async () => {
    await renderDetails(mockLesson);
    expect(screen.getByText(/Окончание:/)).toBeInTheDocument();
  });

  it("should render description when provided", async () => {
    await renderDetails(mockLesson);
    expect(screen.getByText("📝 Описание")).toBeInTheDocument();
    expect(screen.getByText("Test description")).toBeInTheDocument();
  });

  it("should not render description section when not provided", async () => {
    const lessonWithoutDescription = { ...mockLesson, description: undefined };
    await renderDetails(lessonWithoutDescription);
    expect(screen.queryByText("📝 Описание")).not.toBeInTheDocument();
  });

  it("should render homework when provided", async () => {
    await renderDetails(mockLesson);
    expect(screen.getByText("📖 Домашнее задание")).toBeInTheDocument();
    expect(screen.getByText("Do exercises 1-10")).toBeInTheDocument();
  });

  it("should not render homework section when not provided", async () => {
    const lessonWithoutHomework = { ...mockLesson, homework: undefined };
    await renderDetails(lessonWithoutHomework);
    expect(screen.queryByText("📖 Домашнее задание")).not.toBeInTheDocument();
  });

  it("should render notes when provided", async () => {
    await renderDetails(mockLesson);
    expect(screen.getByText("🗒️ Заметки")).toBeInTheDocument();
    expect(screen.getByText("Important notes")).toBeInTheDocument();
  });

  it("should not render notes section when not provided", async () => {
    const lessonWithoutNotes = { ...mockLesson, notes: undefined };
    await renderDetails(lessonWithoutNotes);
    expect(screen.queryByText("🗒️ Заметки")).not.toBeInTheDocument();
  });

  it("should render grade when provided", async () => {
    const lessonWithGrade = { ...mockLesson, grade: 5 };
    await renderDetails(lessonWithGrade);
    expect(screen.getByText("⭐ Оценка")).toBeInTheDocument();
  });

  it("should not render grade section when not provided", async () => {
    await renderDetails(mockLesson);
    expect(screen.queryByText("⭐ Оценка")).not.toBeInTheDocument();
  });

  it("should render time section", async () => {
    await renderDetails(mockLesson);
    expect(screen.getByText("📅 Время")).toBeInTheDocument();
  });

  it("should render mathematics subject correctly", async () => {
    const mathLesson = { ...mockLesson, subject: "MATHEMATICS" as const };
    await renderDetails(mathLesson);
    expect(screen.getByText(/Математика/)).toBeInTheDocument();
  });

  it("should render different lesson types", async () => {
    const ogeLesson = { ...mockLesson, lessonType: "OGE" as const };
    await renderDetails(ogeLesson);
    expect(screen.getByText(/ОГЭ/)).toBeInTheDocument();
  });

  it("should render recurring lesson indicator when applicable", async () => {
    const recurringLesson = { ...mockLesson, isRecurring: true };
    await renderDetails(recurringLesson);
    // Component should show some indication of recurring status
  });
  it("should render the full commission badge for a fact credit", async () => {
    await renderDetails({ ...mockLesson, commissionCredit: { amount: 1000, state: "FACT" } });

    expect(screen.getByText(/^в счёт комиссии: /)).toBeInTheDocument();
    expect(screen.getByTestId("HandshakeIcon")).toBeInTheDocument();
  });

  it("should render the full commission badge for a forecast credit", async () => {
    await renderDetails({ ...mockLesson, commissionCredit: { amount: 500, state: "FORECAST" } });

    expect(screen.getByText(/^план, в счёт комиссии: ~/)).toBeInTheDocument();
    expect(screen.getByTestId("HandshakeOutlinedIcon")).toBeInTheDocument();
  });

  it("should render no commission badge without a credit", async () => {
    await renderDetails(mockLesson);

    expect(screen.queryByTestId("HandshakeIcon")).toBeNull();
    expect(screen.queryByTestId("HandshakeOutlinedIcon")).toBeNull();
  });

  describe("received amount mark", () => {
    it("should show the received amount next to the price when it differs", async () => {
      await renderDetails({ ...mockLesson, isPaid: true, receivedAmount: 1800 });

      expect(screen.getByText(/^получено 1\s800\s₽$/)).toBeInTheDocument();
      expect(
        screen.getByRole("img", { name: /^Получено 1\s800\s₽, стоимость урока 1\s500\s₽$/ })
      ).toBeInTheDocument();
    });

    it("should show nothing received for a paid lesson with zero received amount", async () => {
      await renderDetails({ ...mockLesson, isPaid: true, receivedAmount: 0 });

      expect(screen.getByText(/^получено 0\s₽$/)).toBeInTheDocument();
    });

    it("should not show the mark when the received amount equals the price", async () => {
      await renderDetails({ ...mockLesson, isPaid: true, receivedAmount: 1500 });

      expect(screen.queryByText(/получено/i)).not.toBeInTheDocument();
    });

    it("should not show the mark for an unpaid lesson", async () => {
      await renderDetails({ ...mockLesson, isPaid: false, receivedAmount: 1800 });

      expect(screen.queryByText(/получено/i)).not.toBeInTheDocument();
    });
  });

  it("lists original receipts and lets the user choose the exact receipt for a refund", async () => {
    const allocations = [
      {
        allocationId: "a",
        receiptId: "first",
        amount: 200,
        refundedAmount: 0,
        paymentDate: "2026-01-15T10:00:00.000Z",
        isTaxExempt: true,
        taxIndependent: true,
        isStandalone: false,
        refundRevision: 0,
      },
      {
        allocationId: "b",
        receiptId: "second",
        amount: 1300,
        refundedAmount: 0,
        paymentDate: "2026-01-20T10:00:00.000Z",
        isTaxExempt: false,
        taxIndependent: true,
        isStandalone: true,
        refundRevision: 0,
      },
    ];
    const lesson = {
      ...mockLesson,
      isPaid: true,
      receivedAmount: 1500,
      paymentReceiptId: null,
      paymentAllocations: allocations,
    };
    const load = vi.fn(() => ({
      ...groupPayment,
      id: "second",
      allocations: [
        {
          ...groupPayment.allocations[0],
          lessonId: lesson.id,
          allocationId: "b",
          receivedAmount: 1300,
        },
      ],
    }));
    const scope = fork({ handlers: [[paymentRefundsModel.loadRefundSourceFx, load]] });
    await renderDetails(lesson, scope);
    expect(screen.getByText("Без налога")).toBeVisible();
    expect(screen.getByText("С налогом")).toBeVisible();
    expect(screen.getAllByRole("button", { name: /^Открыть поступление/ })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Добавить оплату" })).not.toBeInTheDocument();
    const refunds = screen.getAllByRole("button", { name: /^Возврат / });
    expect(refunds).toHaveLength(2);
    await userEvent.click(refunds[1]);
    expect(load).toHaveBeenCalledWith({
      kind: "receipt",
      id: "second",
      lessonId: lesson.id,
      location: "lesson",
    });
  });

  describe("tax-exempt switch", () => {
    const tutor = (taxEnabled: boolean): User => ({
      id: "user-1",
      email: "tutor@test.local",
      name: "Учитель",
      createdAt: "2026-01-01T00:00:00.000Z",
      isEmailVerified: true,
      taxEnabled,
    });

    const renderWithTax = (taxEnabled: boolean, lesson: Lesson) =>
      renderDetails(lesson, fork({ values: [[userModel.$user, tutor(taxEnabled)]] }));

    it.each([true, false])(
      "should show the switch with isTaxExempt = %s when tax accounting is enabled",
      async (isTaxExempt) => {
        await renderWithTax(true, { ...mockLesson, isTaxExempt });

        const control = screen.getByRole("switch", { name: "Не облагается налогом" });
        expect((control as HTMLInputElement).checked).toBe(isTaxExempt);
      }
    );

    it("should hide the switch when tax accounting is disabled", async () => {
      await renderWithTax(false, { ...mockLesson, isTaxExempt: true });

      expect(screen.queryByRole("switch", { name: "Не облагается налогом" })).toBeNull();
    });
  });

  it("should show the calls of the lesson when there are any", async () => {
    mockedGetLessonCalls.mockResolvedValue([
      {
        id: "call-1",
        peerName: "Иван Иванов",
        direction: "outgoing",
        startedAt: "2026-01-15T10:01:00.000Z",
        durationSeconds: 1800,
        status: "COMPLETED",
        lesson: null,
      },
    ]);
    await renderDetails(mockLesson);

    expect(screen.getByRole("list", { name: "Звонки по уроку" })).toBeInTheDocument();
    expect(mockedGetLessonCalls).toHaveBeenCalledWith("1");
  });

  it("should not show a calls block for a lesson without calls", async () => {
    await renderDetails(mockLesson);

    expect(mockedGetLessonCalls).toHaveBeenCalledWith("1");
    expect(screen.queryByText("📞 Звонки по уроку")).not.toBeInTheDocument();
  });
});
