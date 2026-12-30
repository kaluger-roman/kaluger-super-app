import { randomUUID } from "node:crypto";

import { test, expect } from "../fixtures";
import { apiRequest } from "../helpers/api";
import { createAndLoginTutor } from "../helpers/auth";
import { fillDatePicker, formatDdMmYyyy } from "../helpers/datepicker";
import { createLesson, createStudentFor, setTaxPeriodsFor } from "../helpers/db";

const ONE_HOUR = 60 * 60 * 1000;

const daysAgo = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() - days);
  date.setHours(12, 0, 0, 0);
  return date;
};

const calendarDay = (date: Date) => {
  const digits = formatDdMmYyyy(date);
  return `${digits.slice(4)}-${digits.slice(2, 4)}-${digits.slice(0, 2)}`;
};

test.describe(
  "Частичная оплата урока и доплата",
  { tag: ["@regression", "@lessons", "@reports"] },
  () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

    test("репетитор видит недоплату на телефоне, записывает второе поступление с отдельным налогом и сверяет историю", async ({
      page,
    }) => {
      const { userId, token } = await createAndLoginTutor(page, { taxEnabled: true });
      await setTaxPeriodsFor(userId, [{ startDate: daysAgo(7), rate: 6 }]);
      const name = "София Орлова";
      const { student } = await createStudentFor(userId, { name });
      const allocations = [];
      for (const [offset, amountKopecks] of [
        [4, 100000],
        [3, 100000],
        [2, 20000],
      ] as const) {
        const start = daysAgo(offset);
        const { lesson } = await createLesson({
          tutorId: userId,
          studentId: student.id,
          startTime: start,
          endTime: new Date(start.getTime() + ONE_HOUR),
          status: "COMPLETED",
          price: 1000,
          isTaxExempt: true,
        });
        const { lesson: saved } = await apiRequest<{ lesson: { updatedAt: string } }>(
          `/api/lessons/${lesson.id}`,
          { token, expectStatus: 200 }
        );
        allocations.push({
          lessonId: lesson.id,
          expectedUpdatedAt: saved.updatedAt,
          amountKopecks,
          isTaxExempt: true,
        });
      }
      await apiRequest("/api/payment-receipts", {
        method: "POST",
        token,
        expectStatus: 200,
        body: {
          requestId: randomUUID(),
          studentId: student.id,
          amountKopecks: 220000,
          date: calendarDay(daysAgo(2)),
          allocations,
        },
      });

      await page.goto("/lessons");
      await page.getByRole("tab", { name: "Прошедшие" }).click();
      const studentCards = page.getByRole("heading", { name });
      await expect(studentCards).toHaveCount(3);
      await expect(page.getByText(/^Зачтено\s+200\s*₽$/)).toBeVisible();
      const onlyUnpaid = page.getByRole("switch", { name: "Только неоплаченные" });
      await page.getByRole("button", { name: "Как работает фильтр «Только неоплаченные»" }).tap();
      await expect(page.getByRole("tooltip")).toContainText(/частично оплаченные/);
      await expect(onlyUnpaid).not.toBeChecked();
      await onlyUnpaid.check();
      await expect(studentCards).toHaveCount(1);
      await studentCards.click();

      const lessonDialog = page.getByRole("dialog", { name: /^Урок/ });
      await lessonDialog.getByRole("button", { name: "Добавить оплату" }).click();
      const payment = page.getByRole("dialog", { name: "Добавить оплату" });
      await expect(payment.getByLabel("Получено (₽)")).toHaveValue("800");
      const tax = payment.getByRole("checkbox", { name: "Без налога" });
      await expect(tax).toBeChecked();
      await tax.uncheck();
      await payment.getByRole("button", { name: "Подтвердить" }).click();
      await expect(payment).toBeHidden();
      await expect(lessonDialog.getByRole("button", { name: /Открыть поступление/ })).toHaveCount(
        2
      );

      const { lesson: paid } = await apiRequest<{
        lesson: {
          receivedAmount: number;
          paymentAllocations: Array<{ amount: number; isTaxExempt: boolean }>;
        };
      }>(`/api/lessons/${allocations[2].lessonId}`, { token, expectStatus: 200 });
      expect(paid.receivedAmount).toBe(1000);
      expect(paid.paymentAllocations).toHaveLength(2);
      expect(paid.paymentAllocations).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ amount: 200, isTaxExempt: true }),
          expect.objectContaining({ amount: 800, isTaxExempt: false }),
        ])
      );
      await lessonDialog.getByRole("button", { name: "Закрыть", exact: true }).click();
      await expect(studentCards).toHaveCount(0);

      await page.goto("/reports");
      await fillDatePicker(page, "Дата начала", formatDdMmYyyy(daysAgo(5)));
      await fillDatePicker(page, "Дата окончания", formatDdMmYyyy(new Date()));
      await page.getByRole("button", { name: "Обновить" }).click();
      await expect(page.getByTestId("payments-in-range")).toHaveText(/^3\s000\s*₽$/);
      await expect(page.getByTestId("tax-amount")).toHaveText(/^48\s*₽$/);
      await page.getByRole("tab", { name: "История поступлений" }).click();
      const history = page.getByRole("region", { name: "История поступлений" });
      await expect(
        history
          .getByRole("group", { name: "Итог за период" })
          .getByText("2 поступления", { exact: true })
      ).toBeVisible();
      await expect(history.getByRole("button", { name: /София Орлова.*2\s200/ })).toHaveCount(1);
      await expect(history.getByRole("button", { name: /София Орлова.*800/ })).toHaveCount(1);
      await expect(history.getByTestId("income-history-total")).toHaveText(/^3\s000\s*₽$/);
    });

    test("репетитор снижает стоимость до полученной суммы и урок исчезает из фильтрованного списка", async ({
      page,
      tutor,
    }) => {
      const name = "Павел Соколов";
      const { student } = await createStudentFor(tutor.userId, { name });
      const start = daysAgo(1);
      const { lesson: seeded } = await createLesson({
        tutorId: tutor.userId,
        studentId: student.id,
        startTime: start,
        endTime: new Date(start.getTime() + ONE_HOUR),
        status: "COMPLETED",
        price: 1000,
        isPaid: true,
        receivedAmount: 200,
        paymentDate: start,
      });
      await page.goto("/lessons");
      await page.getByRole("tab", { name: "Прошедшие" }).click();
      await page.getByRole("switch", { name: "Только неоплаченные" }).check();
      const card = page.getByRole("heading", { name });
      await expect(card).toBeVisible();
      await card.click();
      await page
        .getByRole("dialog", { name: /^Урок/ })
        .getByRole("button", { name: "Редактировать" })
        .click();
      const form = page.getByRole("dialog", { name: "Редактировать урок" });
      await form.getByLabel("Стоимость урока (₽)").fill("200");
      await form.getByRole("button", { name: "Обновить урок" }).click();
      await expect(form).toBeHidden();
      await expect(page.getByRole("tab", { name: "Прошедшие" })).toBeVisible();
      const { lesson } = await apiRequest<{ lesson: { price: number; receivedAmount: number } }>(
        `/api/lessons/${seeded.id}`,
        { token: tutor.token, expectStatus: 200 }
      );
      expect(lesson).toMatchObject({ price: 200, receivedAmount: 200 });
      await expect(card).toHaveCount(0);
    });
  }
);
