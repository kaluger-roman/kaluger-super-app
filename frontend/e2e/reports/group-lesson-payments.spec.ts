import type { Page } from "@playwright/test";

import { test, expect } from "../fixtures";
import { createAndLoginTutor } from "../helpers/auth";
import { fillDatePicker, formatDdMmYyyy } from "../helpers/datepicker";
import { createLesson, createStudentFor, getLessonsFor, setTaxPeriodsFor } from "../helpers/db";

const ONE_HOUR = 60 * 60 * 1000;

const daysAgo = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() - days);
  date.setHours(12, 0, 0, 0);
  return date;
};

const seedTwoLessons = async (
  tutorId: string,
  name: string,
  { isPaid = false, secondTaxExempt = false } = {}
) => {
  const { student } = await createStudentFor(tutorId, { name });
  const first = daysAgo(3);
  const second = daysAgo(1);

  await createLesson({
    tutorId,
    studentId: student.id,
    subject: "MATHEMATICS",
    startTime: first,
    endTime: new Date(first.getTime() + ONE_HOUR),
    status: "COMPLETED",
    price: 1200,
    isPaid,
    paymentDate: isPaid ? first : null,
  });
  await createLesson({
    tutorId,
    studentId: student.id,
    subject: "PHYSICS",
    startTime: second,
    endTime: new Date(second.getTime() + ONE_HOUR),
    status: "COMPLETED",
    price: 1800,
    isPaid,
    paymentDate: isPaid ? second : null,
    isTaxExempt: secondTaxExempt,
  });
};

const openHistory = async (page: Page) => {
  await page.goto("/reports");
  await expect(page.getByRole("tab", { name: "Сводка" })).toHaveAttribute("aria-selected", "true");
  await fillDatePicker(page, "Дата начала", formatDdMmYyyy(daysAgo(4)));
  await fillDatePicker(page, "Дата окончания", formatDdMmYyyy(new Date()));
  await page.getByRole("button", { name: "Обновить" }).click();
  await page.getByRole("tab", { name: "История поступлений" }).click();
  return page.getByRole("region", { name: "История поступлений" });
};

test.describe("Одно поступление за несколько уроков", { tag: ["@regression", "@reports"] }, () => {
  test("репетитор записывает поступление из пустой истории и сверяет сумму до копейки", async ({
    page,
    tutor,
  }) => {
    await seedTwoLessons(tutor.userId, "Мария Петрова");
    const history = await openHistory(page);
    const record = history.getByRole("button", { name: "Записать поступление" });
    await expect(history.getByTestId("income-history-total")).toHaveCount(0);

    await record.click();
    const studentDialog = page.getByRole("dialog", { name: "Записать поступление" });
    await studentDialog.getByRole("combobox", { name: "Ученик" }).fill("Мария");
    await page.getByRole("option", { name: "Мария Петрова" }).click();
    await studentDialog.getByRole("button", { name: "Продолжить" }).click();

    const picker = page.getByRole("dialog", { name: "Выбрать уроки" });
    await picker.getByRole("checkbox", { name: /Математика/ }).check();
    await picker.getByRole("checkbox", { name: /Физика/ }).check();
    await picker.getByRole("button", { name: "Продолжить" }).click();

    const distribution = page.getByRole("dialog", { name: "Записать поступление" });
    await distribution.getByRole("textbox", { name: "Получено" }).fill("3000,01");
    const save = distribution.getByRole("button", { name: "Сохранить поступление" });
    await expect(save).toBeDisabled();
    await distribution
      .getByRole("listitem")
      .filter({ hasText: "Математика" })
      .getByRole("textbox", { name: /^Зачтено за/ })
      .fill("1200,01");
    await save.click();

    await expect(history.getByTestId("income-history-total")).toHaveText(/^3\s000,01\s₽$/);
    const receipt = history.getByRole("button", { name: /Мария Петрова.*3\s000,01/ });
    await expect(receipt).toHaveCount(1);
    await receipt.click();
    await expect(history.getByRole("button", { name: "Детали поступления" })).toBeVisible();

    await page.getByRole("tab", { name: "Сводка" }).click();
    await expect(page.getByTestId("payments-in-range")).toHaveText(/^3\s000,01\s₽$/);
    const { lessons } = await getLessonsFor(tutor.userId);
    expect(lessons.map(({ isPaid }) => isPaid)).toEqual([true, true]);
  });

  test("репетитор добавляет второй урок из диалога исходного урока", async ({ page, tutor }) => {
    await seedTwoLessons(tutor.userId, "Пётр Соколов");
    await page.goto("/lessons");
    await page.getByRole("tab", { name: "Прошедшие" }).click();
    await page
      .getByRole("heading", { name: /Пётр Соколов/ })
      .first()
      .click();

    await page.getByRole("dialog").getByLabel("Не оплачено").click();
    await page
      .getByRole("dialog", { name: "Отметить как оплачено" })
      .getByRole("button", { name: "Добавить уроки" })
      .click();
    const picker = page.getByRole("dialog", { name: "Добавить уроки" });
    const anchor = picker.getByRole("group", { name: "Текущий урок" }).getByRole("checkbox");
    await expect(anchor).toBeChecked();
    await expect(anchor).toBeDisabled();
    await picker.getByRole("group", { name: "Доступные уроки" }).getByRole("checkbox").check();
    await picker.getByRole("button", { name: "Продолжить" }).click();
    await page
      .getByRole("dialog", { name: "Оплата нескольких уроков" })
      .getByRole("button", { name: "Сохранить поступление" })
      .click();

    const lesson = page.getByRole("dialog", { name: /^Урок/ });
    await expect(lesson.getByRole("heading", { name: "Оплачено" })).toBeVisible();
    await lesson.getByRole("button", { name: "Открыть поступление" }).click();
    const details = page.getByRole("dialog", { name: "Детали поступления" });
    await expect(details).toBeVisible();
    await details.getByRole("button", { name: "Закрыть" }).click();

    const history = await openHistory(page);
    await expect(history.getByTestId("income-history-total")).toHaveText(/^3\s000\s₽$/);
    await expect(history.getByRole("button", { name: /Пётр Соколов.*3\s000/ })).toHaveCount(1);
  });

  test("репетитор объединяет оплаты с разным налоговым режимом и разделяет поступление", async ({
    page,
  }) => {
    const { userId } = await createAndLoginTutor(page, { taxEnabled: true });
    await setTaxPeriodsFor(userId, [{ startDate: daysAgo(5).toISOString(), rate: 6 }], true);
    await seedTwoLessons(userId, "Анна Смирнова", { isPaid: true, secondTaxExempt: true });
    const history = await openHistory(page);
    await page.getByRole("tab", { name: "Сводка" }).click();
    await expect(page.getByText("2 поступления по дате получения денег")).toBeVisible();
    await page.getByRole("tab", { name: "История поступлений" }).click();
    await history.getByRole("button", { name: "Объединить оплаты" }).click();
    const candidates = history.getByRole("checkbox", { name: /Выбрать.*Анна Смирнова/ });
    await expect(candidates).toHaveCount(2);
    await candidates.first().check();
    await candidates.last().check();
    await history.getByRole("button", { name: "К объединению" }).click();

    const mergeDialog = page.getByRole("dialog", { name: "Объединить оплаты" });
    await expect(mergeDialog.getByText("С налогом", { exact: true })).toBeVisible();
    await expect(mergeDialog.getByText("Без налога", { exact: true })).toBeVisible();
    const dateSections = mergeDialog
      .getByRole("group", { name: "Дата получения" })
      .getByRole("spinbutton");
    const dateDigits = formatDdMmYyyy(daysAgo(2));
    await dateSections.nth(0).click();
    await page.keyboard.type(dateDigits.slice(0, 2));
    await dateSections.nth(1).click();
    await page.keyboard.type(dateDigits.slice(2, 4));
    await dateSections.nth(2).click();
    await page.keyboard.type(dateDigits.slice(4));
    const merge = mergeDialog.getByRole("button", { name: "Объединить оплаты" });
    await expect(merge).toBeEnabled();
    await merge.click();
    await expect(mergeDialog).toBeHidden();

    const receipt = history.getByRole("button", { name: /Анна Смирнова.*3\s000/ });
    await expect(receipt).toHaveCount(1);
    await expect(history.getByTestId("income-history-total")).toHaveText(/^3\s000\s₽$/);
    await page.getByRole("tab", { name: "Сводка" }).click();
    await expect(page.getByTestId("payments-in-range")).toHaveText(/^3\s000\s₽$/);
    await expect(page.getByText("1 поступление по дате получения денег")).toBeVisible();
    await expect(page.getByTestId("tax-amount")).toHaveText(/^72\s₽$/);
    await page.getByRole("tab", { name: "История поступлений" }).click();

    await receipt.click();
    await history.getByRole("button", { name: "Детали поступления" }).click();
    const details = page.getByRole("dialog", { name: "Детали поступления" });
    await expect(details.getByText("С налогом", { exact: true })).toBeVisible();
    await expect(details.getByText("Без налога", { exact: true })).toBeVisible();
    await details.getByRole("button", { name: "Исключить ошибочную запись" }).click();
    const incorrect = page.getByRole("dialog", { name: "Исключить ошибочное поступление" });
    await expect(incorrect.getByRole("button", { name: "Исключить поступление" })).toBeDisabled();
    await incorrect
      .getByRole("checkbox", { name: "Деньги по этому поступлению не приходили" })
      .check();
    await expect(incorrect.getByRole("button", { name: "Исключить поступление" })).toBeEnabled();
    await incorrect.getByRole("button", { name: "Назад" }).click();

    await details.getByRole("button", { name: "Разделить" }).click();
    const splitDialog = page.getByRole("dialog", { name: "Разделить поступление" });
    await splitDialog.getByRole("button", { name: "Разделить" }).click();
    await expect(splitDialog).toBeHidden();
    await expect(history.getByRole("button", { name: /Анна Смирнова.*1\s[28]00/ })).toHaveCount(2);
    await expect(history.getByTestId("income-history-total")).toHaveText(/^3\s000\s₽$/);
  });
});
