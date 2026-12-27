import { ThemeProvider } from "@mui/material";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fork } from "effector";
import { Provider } from "effector-react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { studentModel } from "@entities";
import { theme } from "@shared";
import type { Student } from "@shared";

import type { LessonFormData } from "../../LessonForm.types";
import { StudentSelector } from "../StudentSelector";

const makeStudent = (over: Partial<Student> = {}): Student => ({
  id: "s-1",
  name: "Иван Иванов",
  phone: "+79991234567",
  contactMethod: "WHATSAPP",
  archived: false,
  hourlyRate: 2000,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...over,
});

const baseFormData: LessonFormData = {
  withoutStudent: false,
  prospectName: "",
  prospectPhone: "",
  prospectContactMethod: "",
  studentId: "",
  subject: "MATHEMATICS",
  lessonType: "EGE",
  description: "",
  startTime: new Date("2026-03-01T10:00:00.000Z"),
  endTime: new Date("2026-03-01T11:30:00.000Z"),
  price: "2000",
  homework: "",
  notes: "",
  isRecurring: false,
  isPaid: false,
  isHomeworkSentByTeacher: false,
  receivedAmount: "",
};

const renderWith = (
  students: Student[],
  archived: Student[],
  props: Partial<React.ComponentProps<typeof StudentSelector>> = {}
) => {
  const scope = fork({
    values: [
      [studentModel.$students, students],
      [studentModel.$archivedStudents, archived],
    ],
  });

  const onChange = props.onChange ?? vi.fn();

  render(
    <Provider value={scope}>
      <ThemeProvider theme={theme}>
        <StudentSelector
          formData={baseFormData}
          errors={{}}
          isLoading={false}
          isMobile={false}
          {...props}
          onChange={onChange}
        />
      </ThemeProvider>
    </Provider>
  );

  return { onChange };
};

describe("StudentSelector", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should filter options by case-insensitive substring of student name", async () => {
    const user = userEvent.setup();
    const ivan = makeStudent({ id: "s-1", name: "Иван Иванов" });
    const petya = makeStudent({ id: "s-2", name: "Пётр Петров" });
    const masha = makeStudent({ id: "s-3", name: "Маша Сидорова" });

    renderWith([ivan, petya, masha], []);

    const input = screen.getByRole("combobox", { name: /ученик/i });
    await user.click(input);
    await user.type(input, "пет");

    const listbox = await screen.findByRole("listbox");
    expect(within(listbox).getByText("Пётр Петров")).toBeInTheDocument();
    expect(within(listbox).queryByText("Иван Иванов")).not.toBeInTheDocument();
    expect(within(listbox).queryByText("Маша Сидорова")).not.toBeInTheDocument();
  });

  it("should show 'Учеников не найдено' when no match", async () => {
    const user = userEvent.setup();
    renderWith([makeStudent({ name: "Иван" })], []);

    const input = screen.getByRole("combobox", { name: /ученик/i });
    await user.click(input);
    await user.type(input, "xyz");

    expect(await screen.findByText("Учеников не найдено")).toBeInTheDocument();
  });

  it("should call onChange with selected student id when option is picked", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn().mockReturnValue(vi.fn());
    const inner = vi.fn();
    onChange.mockReturnValue(inner);

    const ivan = makeStudent({ id: "s-1", name: "Иван Иванов" });
    const petya = makeStudent({ id: "s-2", name: "Пётр Петров" });

    renderWith([ivan, petya], [], { onChange });

    const input = screen.getByRole("combobox", { name: /ученик/i });
    await user.click(input);
    const option = await screen.findByText("Пётр Петров");
    await user.click(option);

    expect(onChange).toHaveBeenCalledWith("studentId");
    expect(inner).toHaveBeenCalledWith({ target: { value: "s-2" } });
  });

  it("should show the student grade in the option when present", async () => {
    const user = userEvent.setup();
    const ivan = makeStudent({ id: "s-1", name: "Иван Иванов", grade: 9 });

    renderWith([ivan], []);

    const input = screen.getByRole("combobox", { name: /ученик/i });
    await user.click(input);

    expect(await screen.findByText("9 класс")).toBeInTheDocument();
  });

  it("should not show a grade row when grade is not set", async () => {
    const user = userEvent.setup();
    const ivan = makeStudent({ id: "s-1", name: "Иван Иванов", grade: null });

    renderWith([ivan], []);

    const input = screen.getByRole("combobox", { name: /ученик/i });
    await user.click(input);

    expect(screen.queryByText(/класс$/)).not.toBeInTheDocument();
  });

  it.each([
    { studentId: null, standalone: true, disabled: false },
    { studentId: "s-1", standalone: true, disabled: true },
    { studentId: null, standalone: false, disabled: true },
    { studentId: null, standalone: undefined, disabled: true },
  ])(
    "allows the first student link only for a standalone refund ($studentId, $standalone)",
    async ({ studentId, standalone, disabled }) => {
      const inner = vi.fn();
      const onChange = vi.fn().mockReturnValue(inner);
      renderWith([makeStudent()], [], {
        onChange,
        lesson: {
          id: "trial",
          status: "SCHEDULED",
          subject: "MATHEMATICS",
          lessonType: "EGE",
          studentId,
          startTime: "2090-10-10T10:00:00Z",
          endTime: "2090-10-10T11:00:00Z",
          createdAt: "2026-01-01T10:00:00Z",
          updatedAt: "2026-01-01T10:00:00Z",
          isPaid: true,
          paymentReceiptId: "trial-receipt",
          paymentReceiptStandalone: standalone,
          refundedAmount: 300,
          receivedAmount: 1000,
        },
      });
      const input = screen.getByRole("combobox", { name: /ученик/i });
      expect(input).toHaveProperty("disabled", disabled);
      if (!disabled) {
        const user = userEvent.setup();
        await user.click(input);
        await user.click(screen.getByRole("option", { name: /Иван Иванов/i }));
      }
      expect(onChange.mock.calls).toEqual(disabled ? [] : [["studentId"]]);
      expect(inner.mock.calls).toEqual(disabled ? [] : [[{ target: { value: "s-1" } }]]);
    }
  );

  it.each([
    { standalone: true, refunded: 0, disabled: false },
    { standalone: true, refunded: 300, disabled: true },
    { standalone: false, refunded: 0, disabled: true },
    { standalone: undefined, refunded: 0, disabled: true },
  ])(
    "allows reassignment only after all standalone refunds are excluded ($standalone, $refunded)",
    async ({ standalone, refunded, disabled }) => {
      const inner = vi.fn();
      const onChange = vi.fn().mockReturnValue(inner);
      renderWith([makeStudent(), makeStudent({ id: "s-2", name: "Другой ученик" })], [], {
        onChange,
        formData: { ...baseFormData, studentId: "s-1" },
        lesson: {
          id: "paid",
          status: "SCHEDULED",
          subject: "MATHEMATICS",
          lessonType: "EGE",
          studentId: "s-1",
          startTime: "2090-10-10T10:00:00Z",
          endTime: "2090-10-10T11:00:00Z",
          createdAt: "2026-01-01T10:00:00Z",
          updatedAt: "2026-01-01T10:00:00Z",
          isPaid: true,
          paymentReceiptId: "receipt",
          paymentReceiptStandalone: standalone,
          refundedAmount: refunded,
          receivedAmount: 1000,
        },
      });
      const input = screen.getByRole("combobox", { name: /ученик/i });
      expect(input).toHaveProperty("disabled", disabled);
      if (!disabled) {
        await userEvent.click(input);
        await userEvent.click(screen.getByRole("option", { name: /Другой ученик/ }));
      }
      expect(onChange.mock.calls).toEqual(disabled ? [] : [["studentId"]]);
      expect(inner.mock.calls).toEqual(disabled ? [] : [[{ target: { value: "s-2" } }]]);
    }
  );

  it.each([
    ["an active", "active-1", "Активный"],
    ["an archived", "arch-1", "Архивный"],
  ])("should show %s student of a completed lesson", (_, studentId, name) => {
    const active = makeStudent({ id: "active-1", name: "Активный" });
    const archived = makeStudent({ id: "arch-1", name: "Архивный", archived: true });

    renderWith([active], [archived], {
      lesson: {
        id: "lesson-1",
        status: "COMPLETED",
        subject: "MATHEMATICS",
        lessonType: "EGE",
        startTime: "2026-01-01T10:00:00.000Z",
        endTime: "2026-01-01T11:00:00.000Z",
        price: 1000,
        isPaid: false,
        isRecurring: false,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        studentId,
      },
      formData: { ...baseFormData, studentId },
    });

    const input = screen.getByRole("combobox", { name: /ученик/i });
    expect(input).toBeDisabled();
    expect(input).toHaveValue(name);
  });
});
