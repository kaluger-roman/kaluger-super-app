import { randomUUID } from "node:crypto";

import type { Locator, Page } from "@playwright/test";

import { test, expect } from "../fixtures";
import { apiRequest } from "../helpers/api";
import { fillDatePicker, formatDdMmYyyy } from "../helpers/datepicker";
import { createLesson, createStudentFor } from "../helpers/db";
import { registerStudentDirect } from "../helpers/student";

const day = (offset: number) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  date.setHours(12, 0, 0, 0);
  return date;
};

const nextHour = (date: Date) => new Date(date.getTime() + 3600000);

const expectInvalidAmount = async (input: Locator, heading: Locator) => {
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(input).toBeFocused();
  await heading.click();
  await expect(input).not.toBeFocused();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await input.hover();
  await expect(input).toHaveAttribute("aria-invalid", "true");
};

const openPeriod = async (page: Page, start: Date, end: Date) => {
  await fillDatePicker(page, "Дата начала", formatDdMmYyyy(start));
  await fillDatePicker(page, "Дата окончания", formatDdMmYyyy(end));
  await Promise.all([
    page.waitForResponse(
      (response) => response.url().includes("/api/statistics/income-history") && response.ok()
    ),
    page.getByRole("button", { name: "Обновить" }).click(),
  ]);
};

const refundFromLesson = async (page: Page, student: string) => {
  await page.goto("/lessons");
  await page.getByRole("tab", { name: "Прошедшие" }).click();
  const heading = page.getByRole("heading", { name: student });
  await expect(heading).toBeVisible();
  await expect(page.getByRole("button", { name: "Возврат", exact: true })).toHaveCount(0);
  await heading.click();
  const lesson = page.getByRole("dialog").filter({ hasText: student });
  await lesson.getByRole("button", { name: "Возврат", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Возврат", exact: true });
  await expect(form.getByLabel("Сумма возврата")).toHaveValue("1000");
  await form.getByLabel("Сумма возврата").fill("300");
  await form.getByRole("button", { name: "Сохранить" }).click();
  await expect(form).toBeHidden();
  await expect(lesson.getByText(/Осталось за урок/)).toHaveText(/^Осталось за урок\s*700\s*₽$/);
  return lesson;
};

test.describe("Возвраты за уроки", { tag: ["@regression", "@reports", "@lessons"] }, () => {
  test("репетитор возвращает часть прошлой оплаты из урока и сверяет оба периода", async ({
    page,
    tutor,
  }) => {
    const name = "Алина Крылова";
    const { student } = await createStudentFor(tutor.userId, { name });
    const paid = day(-2);
    await createLesson({
      tutorId: tutor.userId,
      studentId: student.id,
      startTime: paid,
      endTime: nextHour(paid),
      status: "COMPLETED",
      price: 1000,
      isPaid: true,
      paymentDate: paid,
    });
    const lesson = await refundFromLesson(page, name);
    await lesson.getByRole("button", { name: "Закрыть", exact: true }).click();
    const hint = page.getByRole("button", {
      name: /Зачтено 700\s*₽.*Оплата отличается от стоимости урока/,
    });
    await hint.focus();
    await expect(page.getByRole("tooltip")).toContainText(/700\s*₽/);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.goto("/reports");
    await openPeriod(page, paid, paid);
    await expect(page.getByTestId("payments-in-range")).toHaveText(/^1\s000\s₽$/);
    await expect(page.getByTestId("earnings")).toHaveText(/^1\s000\s₽$/);
    await openPeriod(page, day(0), day(0));
    await expect(page.getByTestId("payments-in-range")).toHaveText(/^0\s₽$/);
    await expect(page.getByTestId("earnings")).toHaveText(/^−300\s₽$/);
    await expect(page.getByText("1 возврат за период")).toBeVisible();
    await page.getByRole("tab", { name: "История поступлений" }).click();
    const history = page.getByRole("region", { name: "История поступлений" });
    const totals = history.getByRole("group", { name: "Итог за период" });
    await expect(totals.getByText("0 поступлений")).toBeVisible();
    await expect(totals.getByText("−300 ₽", { exact: true })).toBeVisible();
    await history.getByRole("button", { name: /Возврат Алина Крылова −300/ }).click();
    const details = page.getByRole("dialog", { name: "Детали возврата" });
    await details.getByRole("button", { name: "Открыть исходное поступление" }).click();
    const source = page.getByRole("dialog", { name: "Исходное поступление" });
    await expect(source.getByText("1 000 ₽", { exact: true })).toBeVisible();
    await source.getByRole("button", { name: "Закрыть" }).click();
    await openPeriod(page, paid, day(0));
    await expect(totals.getByTestId("income-history-total")).toHaveText(/^1\s000\s₽$/);
    await expect(totals.getByText("700 ₽", { exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Сводка" }).click();
    await expect(page.getByTestId("earnings")).toHaveText(/^700\s₽$/);
  });

  test("репетитор распределяет возврат по двум урокам и исключает ошибочную запись", async ({
    page,
    tutor,
  }) => {
    const { student } = await createStudentFor(tutor.userId, { name: "Ирина Касаткина" });
    const allocations = [];
    for (const [subject, price, when] of [
      ["MATHEMATICS", 1200, -3],
      ["PHYSICS", 800, -1],
    ] as const) {
      const startTime = day(when);
      const { lesson } = await createLesson({
        tutorId: tutor.userId,
        studentId: student.id,
        subject,
        startTime,
        endTime: nextHour(startTime),
        status: "COMPLETED",
        isPaid: false,
        price,
      });
      const result = await apiRequest<{ lesson: { updatedAt: string } }>(
        `/api/lessons/${lesson.id}`,
        { token: tutor.token, expectStatus: 200 }
      );
      allocations.push({
        lessonId: lesson.id,
        expectedUpdatedAt: result.lesson.updatedAt,
        amountKopecks: price * 100,
      });
    }
    const digits = formatDdMmYyyy(day(0));
    const date = `${digits.slice(4)}-${digits.slice(2, 4)}-${digits.slice(0, 2)}`;
    await apiRequest("/api/payment-receipts", {
      method: "POST",
      token: tutor.token,
      expectStatus: 200,
      body: {
        requestId: randomUUID(),
        studentId: student.id,
        amountKopecks: 200000,
        date,
        allocations,
      },
    });
    await page.goto("/reports");
    await page.getByRole("tab", { name: "История поступлений" }).click();
    const history = page.getByRole("region", { name: "История поступлений" });
    await history.getByRole("button", { name: /Ирина Касаткина.*2\s000/ }).click();
    await history.getByRole("button", { name: "Детали поступления" }).click();
    const receipt = page.getByRole("dialog", { name: "Детали поступления" });
    await receipt.getByRole("button", { name: "Возврат", exact: true }).click();
    const form = page.getByRole("dialog", { name: "Возврат", exact: true });
    await form.getByLabel("Сумма возврата").fill("500");
    const save = form.getByRole("button", { name: "Сохранить" });
    const parts = form.getByLabel(/^Возврат за /);
    await expect(parts).toHaveCount(2);
    await parts.first().fill("1200,01");
    await expect(save).toBeDisabled();
    await expect(form.getByText("Укажите от 0 ₽ до доступной суммы за каждый урок.")).toBeVisible();
    await expectInvalidAmount(parts.first(), form.getByRole("heading", { name: "Возврат" }));
    await parts.first().fill("100");
    await expect(save).toBeDisabled();
    await parts.last().fill("400");
    await expect(save).toBeEnabled();

    const daySection = form
      .getByRole("group", { name: "Дата возврата" })
      .getByRole("spinbutton")
      .first();
    await daySection.click();
    await page.keyboard.press("Backspace");
    await expect(save).toBeDisabled();
    await daySection.click();
    await page.keyboard.type(formatDdMmYyyy(day(0)).slice(0, 2), { delay: 30 });
    await expect(save).toBeEnabled();

    await save.click();
    await expect(form).toBeHidden();
    await expect(
      receipt.getByRole("button", { name: "Закрыть подтверждение возврата", exact: true })
    ).toBeVisible();
    await receipt.getByRole("button", { name: "Закрыть", exact: true }).click();
    await expect(receipt).toBeHidden();
    const totals = history.getByRole("group", { name: "Итог за период" });
    await expect(totals.getByText("1 500 ₽", { exact: true })).toBeVisible();
    const refund = history.getByRole("button", { name: /Возврат Ирина Касаткина −500/ });
    await refund.click();
    const details = page.getByRole("dialog", { name: "Детали возврата" });
    await expect(details.getByText("100 ₽", { exact: true })).toBeVisible();
    await expect(details.getByText("400 ₽", { exact: true })).toBeVisible();
    await details.getByRole("button", { name: "Исключить запись" }).click();
    await page.getByRole("button", { name: "Исключить возврат", exact: true }).click();
    await expect(page.getByText(/Возврат исключён/)).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Закрыть" }).click();
    await expect(refund).toHaveCount(0);
    await expect(totals.getByText("0 возвратов")).toBeVisible();
    await expect(totals.getByTestId("income-history-total")).toHaveText(/^2\s000\s₽$/);

    await page.reload();
    await page.getByRole("tab", { name: "История поступлений" }).click();
    const grouped = history.getByRole("button", { name: /Ирина Касаткина.*2\s000/ });
    const quickRefund = history.getByRole("button", { name: "Возврат", exact: true });
    await expect(grouped).toHaveAttribute("aria-expanded", "false");
    await quickRefund.click();
    await expect(form.getByLabel("Сумма возврата")).toHaveValue("2000");
    await form.getByLabel("Сумма возврата").fill("500");
    await parts.first().fill("500");
    await parts.last().fill("0");
    await save.click();
    await expect(form).toBeHidden();
    await expect(history.getByText(/Записан возврат 500\s₽ от/)).toBeVisible();
    await expect(history.getByText(/Остаток/)).toHaveText(/Остаток\s*1\s500\s*₽/);
    await expect(grouped).toHaveAttribute("aria-expanded", "false");

    await page.setViewportSize({ width: 375, height: 812 });
    await quickRefund.click();
    await expect(form.getByLabel("Сумма возврата")).toHaveValue("1500");
    await expect(parts.first()).toHaveValue("700");
    await expect(parts.last()).toHaveValue("800");
    await save.click();
    await expect(form).toBeHidden();
    await expect(history.getByText(/Остаток/)).toHaveText(/Остаток\s*0\s*₽/);
    await expect(quickRefund).toHaveCount(0);
    await expect(grouped).toHaveAttribute("aria-expanded", "false");
    await grouped.click();
    await expect(history.getByRole("button", { name: "Детали поступления" })).toBeVisible();
    await expect(quickRefund).toHaveCount(0);
  });

  test("на телефоне учитель возвращает всю отдельную оплату из истории и открывает связанный урок", async ({
    page,
    tutor,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const { student } = await createStudentFor(tutor.userId, { name: "Анна Воскресенская" });
    const paid = day(-1);
    await createLesson({
      tutorId: tutor.userId,
      studentId: student.id,
      startTime: paid,
      endTime: nextHour(paid),
      status: "COMPLETED",
      price: 1250,
      isPaid: true,
      paymentDate: new Date(),
      receivedAmount: 1250.25,
    });
    await page.goto("/reports");
    await page.getByRole("tab", { name: "История поступлений" }).click();
    const history = page.getByRole("region", { name: "История поступлений" });
    const action = history.getByRole("button", { name: "Возврат", exact: true });
    await action.click();
    const form = page.getByRole("dialog", { name: "Возврат", exact: true });
    await expect(form.getByLabel("Сумма возврата")).toHaveValue("1250,25");
    await form.getByRole("button", { name: "Сохранить" }).click();
    await expect(form).toBeHidden();
    const refund = history.getByRole("button", { name: /Возврат Анна Воскресенская −1\s250,25/ });
    await expect(refund).toBeVisible();
    await expect(action).toHaveCount(0);
    await expect(
      history.getByRole("group", { name: "Итог за период" }).getByText("0 ₽", { exact: true })
    ).toBeVisible();
    const amount = refund.getByText("−1 250,25 ₽", { exact: true });
    await expect(amount).toBeVisible();
    const bounds = await amount.boundingBox();
    if (!bounds) throw new Error("Сумма возврата не видна на экране");
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(375);
    await history.getByRole("button", { name: /Анна Воскресенская.*\+1\s250,25/ }).click();
    const lesson = page.getByRole("dialog").filter({ hasText: "Анна Воскресенская" });
    await expect(lesson.getByText(/Осталось за урок/)).toHaveText(/^Осталось за урок\s*0\s*₽$/);
    await expect(lesson.getByRole("button", { name: "Возврат", exact: true })).toHaveCount(0);
  });

  test("репетитор уточняет дату старой оплаты и исправляет сумму до нуля после исключения возврата", async ({
    page,
    tutor,
  }) => {
    const name = "Мария Соколова";
    const { student } = await createStudentFor(tutor.userId, { name });
    const paid = day(-1);
    const { lesson: seeded } = await createLesson({
      tutorId: tutor.userId,
      studentId: student.id,
      startTime: paid,
      endTime: nextHour(paid),
      status: "COMPLETED",
      price: 1000,
      isPaid: true,
      receivedAmount: 1000,
      paymentDate: null,
    });
    const lessonPath = `/api/lessons/${seeded.id}`;
    const initial = await apiRequest<{ lesson: { updatedAt: string; paymentDate: string | null } }>(
      lessonPath,
      { token: tutor.token, expectStatus: 200 }
    );
    expect(initial.lesson.paymentDate).toBeNull();
    const recorded = await apiRequest<{ receiptId: string }>("/api/payment-receipts/refunds", {
      method: "POST",
      token: tutor.token,
      expectStatus: 200,
      body: {
        kind: "single",
        id: seeded.id,
        lessonId: seeded.id,
        expectedRevision: initial.lesson.updatedAt,
        requestId: randomUUID(),
        date: new Date().toISOString().slice(0, 10),
        amountKopecks: 30000,
        allocations: [{ allocationId: seeded.id, amountKopecks: 30000 }],
      },
    });

    const openReceipt = async () => {
      await page.goto("/lessons");
      await page.getByRole("tab", { name: "Прошедшие" }).click();
      await page.getByRole("heading", { name, exact: true }).click();
      const lesson = page.getByRole("dialog").filter({ hasText: name });
      await lesson.getByRole("button", { name: "Открыть поступление" }).click();
      return page.getByRole("dialog", { name: "Детали поступления" });
    };
    const source = await openReceipt();
    await source.getByRole("button", { name: "Изменить поступление" }).click();
    const edit = page.getByRole("dialog", { name: "Изменить поступление" });
    const confirmation = edit.getByRole("checkbox", { name: "Подтвердить дату оплаты" });
    await expect(confirmation).not.toBeChecked();
    const share = edit.getByRole("textbox", { name: /Зачтено за/ });
    await share.fill("1000,001");
    await expect(edit.getByRole("button", { name: "Сохранить изменения" })).toBeDisabled();
    await expect(
      edit.getByText("Укажите положительные суммы с точностью до копейки.")
    ).toBeVisible();
    await expectInvalidAmount(share, edit.getByRole("heading", { name: "Изменить поступление" }));
    await share.fill("1000");
    await expect(share).toHaveAttribute("aria-invalid", "false");
    await expect(share).toBeFocused();
    await confirmation.check();
    await edit.getByRole("button", { name: "Сохранить изменения" }).click();
    await expect(edit).toBeHidden();
    const corrected = await apiRequest<{ lesson: { paymentDate: string; refundedAmount: number } }>(
      lessonPath,
      { token: tutor.token, expectStatus: 200 }
    );
    expect(corrected.lesson).toMatchObject({ paymentDate: seeded.startTime, refundedAmount: 300 });

    const receiptPath = `/api/payment-receipts/${recorded.receiptId}`;
    const current = await apiRequest<{ revision: string; refunds: { id: string }[] }>(receiptPath, {
      token: tutor.token,
      expectStatus: 200,
    });
    await apiRequest(`${receiptPath}/refunds/${current.refunds[0].id}/void`, {
      method: "POST",
      token: tutor.token,
      expectStatus: 200,
      body: { requestId: randomUUID(), expectedRevision: current.revision, confirmed: true },
    });

    const released = await openReceipt();
    await released.getByRole("button", { name: "Изменить поступление" }).click();
    await edit.getByRole("textbox", { name: "Получено" }).fill("0");
    await edit.getByRole("textbox", { name: /Зачтено за/ }).fill("0");
    await expect(
      edit.getByText("Отметка об оплате урока сохранится, поступление исчезнет из истории.")
    ).toBeVisible();
    await edit.getByRole("button", { name: "Сохранить изменения" }).click();
    await expect(edit).toBeHidden();
    const lesson = page.getByRole("dialog").filter({ hasText: name });
    await expect(lesson.getByRole("button", { name: "Возврат", exact: true })).toHaveCount(0);
    const zero = await apiRequest<{ lesson: object }>(lessonPath, {
      token: tutor.token,
      expectStatus: 200,
    });
    expect(zero.lesson).toMatchObject({
      isPaid: true,
      receivedAmount: 0,
      paymentReceiptId: null,
      refundedAmount: 0,
      paymentDate: seeded.startTime,
    });
  });

  test("на узком экране у оплаченного урока с кабинетом видны все действия", async ({
    page,
    tutor,
  }) => {
    await page.setViewportSize({ width: 320, height: 667 });
    const name = "Елена Сергеевна";
    const { student } = await createStudentFor(tutor.userId, { name });
    await registerStudentDirect(student.id, {
      name,
      email: randomUUID() + "@e2e.local",
      isEmailVerified: true,
    });
    const start = day(1);
    await createLesson({
      tutorId: tutor.userId,
      studentId: student.id,
      startTime: start,
      endTime: nextHour(start),
      status: "SCHEDULED",
      price: 1000,
      isPaid: true,
      paymentDate: new Date(),
      receivedAmount: 1000,
    });
    await page.goto("/lessons");
    await page.getByRole("heading", { name, exact: true }).click();
    const lesson = page.getByRole("dialog").filter({ hasText: name });
    const actions = ["Позвонить", "Возврат", "Редактировать", "Перенести", "Отменить", "Удалить"];
    for (const action of actions) {
      await expect(lesson.getByRole("button", { name: action, exact: true })).toBeInViewport({
        ratio: 1,
      });
    }

    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    for (const action of actions) {
      const button = lesson.getByRole("button", { name: action, exact: true });
      await button.scrollIntoViewIfNeeded();
      await expect(button).toBeInViewport({ ratio: 1 });
      const textFits = await button.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const textNodes = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        for (let node = textNodes.nextNode(); node; node = textNodes.nextNode()) {
          if (!node.textContent?.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const line of Array.from(range.getClientRects())) {
            if (line.left < bounds.left - 1 || line.right > bounds.right + 1) return false;
          }
        }
        return true;
      });
      expect(textFits, `Подпись действия «${action}» полностью помещается в кнопку`).toBe(true);
    }
  });

  test("при отмене урока учитель выбирает перенос остатка и видит его в предоплате", async ({
    page,
    tutor,
  }) => {
    const name = "Роман Власов";
    const { student } = await createStudentFor(tutor.userId, { name });
    const paid = day(-1);
    const future = day(1);
    await createLesson({
      tutorId: tutor.userId,
      studentId: student.id,
      startTime: paid,
      endTime: nextHour(paid),
      status: "COMPLETED",
      price: 1000,
      isPaid: true,
      paymentDate: paid,
    });
    await createLesson({
      tutorId: tutor.userId,
      studentId: student.id,
      startTime: future,
      endTime: nextHour(future),
      status: "SCHEDULED",
      price: 1000,
      isPaid: false,
    });
    const lesson = await refundFromLesson(page, name);
    await lesson.getByRole("button", { name: "Отменить", exact: true }).click();
    const choice = page.getByRole("dialog", { name: /Отменить урок/ });
    const cancel = choice.getByRole("button", { name: "Отменить урок" });
    await expect(cancel).toBeDisabled();
    await expect(choice.getByRole("radio", { name: /Оставить 700\s*₽/ })).toBeVisible();
    await choice.getByRole("radio", { name: /Перенести 700\s*₽/ }).check();
    await cancel.click();
    await expect(choice).toBeHidden();
    await page.goto("/reports");
    await expect(page.getByTestId("prepaid-income")).toHaveText(/^700\s₽$/);
    await openPeriod(page, paid, day(0));
    await expect(page.getByTestId("payments-in-range")).toHaveText(/^1\s000\s₽$/);
    await expect(page.getByText("1 возврат за период")).toBeVisible();
  });
});
