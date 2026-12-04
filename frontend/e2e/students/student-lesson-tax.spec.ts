import { test, expect } from "../fixtures";
import { createAndLoginTutor } from "../helpers/auth";
import { createLesson, createStudentFor, getLessonsFor } from "../helpers/db";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const PAST_UNPAID_COUNT = 15;

test.describe("Налоговый режим ученика", { tag: ["@regression", "@students"] }, () => {
  test("репетитор выбирает уроки из разных периодов, а новый урок наследует правило", async ({
    page,
  }) => {
    const { userId } = await createAndLoginTutor(page, { taxEnabled: true });
    const studentName = "Мария Налоговый режим";
    const { student } = await createStudentFor(userId, { name: studentName, hourlyRate: 1500 });
    const now = Date.now();
    const seedLesson = (dayOffset: number, isPaid = false) => {
      const start = new Date(now + dayOffset * DAY_MS);
      return createLesson({
        tutorId: userId,
        studentId: student.id,
        startTime: start,
        endTime: new Date(start.getTime() + HOUR_MS),
        status: dayOffset < 0 ? "COMPLETED" : "SCHEDULED",
        price: 1500,
        isPaid,
        paymentDate: isPaid ? start : null,
        receivedAmount: isPaid ? 1500 : undefined,
      });
    };

    for (let index = 0; index < PAST_UNPAID_COUNT; index += 1) {
      await seedLesson(-3 - index);
    }
    const { lesson: paid } = await seedLesson(-1, true);
    await seedLesson(4);

    await page.goto("/students");
    await page.getByText(studentName, { exact: true }).click();
    const studentDialog = page.getByRole("dialog", { name: "Ученик", exact: true });
    const rule = studentDialog.getByRole("combobox", { name: "Налоговый режим" });
    const confirmation = page.getByRole("dialog", { name: "Изменить налоговый режим?" });
    const apply = confirmation.getByRole("switch", { name: "Применить к существующим урокам" });

    await expect(rule).toHaveText("С налогом");
    await rule.click();
    await page.getByRole("option", { name: "Без налога", exact: true }).click();
    await expect(apply).not.toBeChecked();
    await confirmation.getByRole("button", { name: "Отмена" }).click();
    await expect(rule).toHaveText("С налогом");

    await rule.click();
    await page.getByRole("option", { name: "Без налога", exact: true }).click();
    await apply.click();
    await expect(
      confirmation.getByRole("checkbox", { name: "Включить оплаченные уроки" })
    ).not.toBeChecked();
    await expect(
      confirmation.getByRole("checkbox", { name: "Сбросить ручные исключения" })
    ).not.toBeChecked();

    await confirmation.getByRole("tab", { name: "Прошедшие", exact: true }).click();
    const past = confirmation.getByRole("tabpanel", { name: "Прошедшие" });
    await expect(past.getByText("Показано 10 из 16")).toBeVisible();
    await expect(past.getByRole("checkbox", { name: /Уже оплачен/ })).toBeDisabled();
    await past.getByRole("checkbox", { name: "Все даты" }).check();

    await confirmation.getByRole("tab", { name: "Предстоящие", exact: true }).click();
    await confirmation
      .getByRole("tabpanel", { name: "Предстоящие" })
      .getByRole("checkbox", { name: "Все даты" })
      .check();
    const summary = confirmation.getByLabel("Итог применения");
    await expect(summary).toContainText(/16\s*Выбрано уроков/);
    await expect(summary).toContainText(/16\s*Изменятся уроки/);
    await expect(summary).toContainText(/0\s*Затронутые поступления/);

    await confirmation.getByRole("tab", { name: "По месяцу" }).click();
    const month = confirmation
      .getByRole("group", { name: "Месяц", exact: true })
      .getByRole("spinbutton")
      .first();
    await month.click();
    await month.press("ArrowUp");
    await expect(month).toBeFocused();
    await month.press("ArrowUp");
    await expect(month).toBeFocused();
    await expect(summary).toContainText(/16\s*Выбрано уроков/);

    await confirmation.getByRole("button", { name: "Сохранить и применить" }).click();
    await expect(confirmation).toBeHidden();
    await expect(rule).toHaveText("Без налога");

    const { lessons } = await getLessonsFor(userId);
    expect(lessons.filter(({ isTaxExempt }) => isTaxExempt)).toHaveLength(16);
    expect(lessons.find(({ id }) => id === paid.id)).toMatchObject({
      isPaid: true,
      isTaxExempt: false,
    });

    await page.goto("/lessons");
    await page.getByRole("button", { name: "Создать урок" }).click();
    const lessonDialog = page.getByRole("dialog");
    await lessonDialog.getByRole("combobox", { name: /Ученик/ }).click();
    await page.getByRole("option", { name: studentName }).click();
    const lessonMode = lessonDialog.getByRole("combobox", { name: "Налоговый режим" });
    await expect(lessonMode).toHaveText("По настройке ученика");
    await expect(lessonDialog.getByText(/Результат по настройке · Без налога/)).toBeVisible();
    await lessonDialog.getByRole("button", { name: "Создать урок" }).click();
    await expect(lessonDialog).toBeHidden();

    const previousIds = new Set(lessons.map(({ id }) => id));
    await expect
      .poll(async () => {
        const { lessons: updated } = await getLessonsFor(userId);
        return updated.find(({ id }) => !previousIds.has(id))?.isTaxExempt;
      })
      .toBe(true);
  });
});
