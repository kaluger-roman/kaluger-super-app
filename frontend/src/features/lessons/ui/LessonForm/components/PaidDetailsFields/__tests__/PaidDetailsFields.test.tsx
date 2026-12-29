import { ThemeProvider } from "@mui/material";
import { fireEvent, render, screen } from "@testing-library/react";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { describe, expect, it } from "vitest";

import { theme } from "@shared";
import type { Lesson } from "@shared";

import { lessonFormModel } from "../../../../../models";
import { prepareFormData } from "../../../../../models/lessonForm.helpers";
import { PaidDetailsFields } from "../PaidDetailsFields";

const paidLesson: Lesson = {
  id: "lesson-1",
  studentId: "student-1",
  subject: "PHYSICS",
  lessonType: "EGE",
  startTime: "2026-01-15T10:00:00.000Z",
  endTime: "2026-01-15T11:00:00.000Z",
  status: "COMPLETED",
  isPaid: true,
  price: 2000,
  receivedAmount: 2000,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const formData = {
  ...prepareFormData(paidLesson),
  paymentDate: "2026-01-10",
  receivedAmount: "1800",
};

const setupFields = (
  scope = fork({
    values: [
      [lessonFormModel.$editingLesson, paidLesson],
      [lessonFormModel.$formData, formData],
    ],
  })
) => {
  render(
    <Provider value={scope}>
      <ThemeProvider theme={theme}>
        <PaidDetailsFields isLoading={false} isMobile={false} />
      </ThemeProvider>
    </Provider>
  );
  return scope;
};

describe("PaidDetailsFields", () => {
  it("should show the payment date and the received amount from the form", () => {
    setupFields();

    expect(screen.getByLabelText("Дата оплаты")).toHaveValue("2026-01-10");
    expect(screen.getByLabelText("Получено (₽)")).toHaveValue(1800);
  });

  it("should write the typed amount into the form data", () => {
    const scope = setupFields();

    fireEvent.change(screen.getByLabelText("Получено (₽)"), { target: { value: "2500" } });

    expect(scope.getState(lessonFormModel.$formData)).toEqual({
      ...formData,
      receivedAmount: "2500",
    });
    expect(screen.getByLabelText("Получено (₽)")).toHaveValue(2500);
  });

  it("should write the payment date into the form data", () => {
    const scope = setupFields();

    fireEvent.change(screen.getByLabelText("Дата оплаты"), { target: { value: "2026-01-12" } });

    expect(scope.getState(lessonFormModel.$formData)).toEqual({
      ...formData,
      paymentDate: "2026-01-12",
    });
    expect(screen.getByLabelText("Дата оплаты")).toHaveValue("2026-01-12");
  });

  it("should show the received amount error of the form model", async () => {
    const scope = fork();
    await allSettled(lessonFormModel.formOpened, {
      scope,
      params: { open: true, lesson: paidLesson },
    });
    await allSettled(lessonFormModel.fieldChanged, {
      scope,
      params: { field: "receivedAmount", value: "" },
    });

    setupFields(scope);

    expect(screen.getByText("Укажите полученную сумму")).toBeInTheDocument();
  });
});
