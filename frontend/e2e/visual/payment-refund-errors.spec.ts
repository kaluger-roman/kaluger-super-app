import { randomUUID } from "node:crypto";

import type { Locator } from "@playwright/test";

import { test, expect } from "../fixtures";
import { apiRequest } from "../helpers/api";
import { createLesson, createStudentFor } from "../helpers/db";

const today = new Date("2025-12-10T12:00:00+03:00");
const oneHour = 60 * 60 * 1000;

const captureInvalidShare = async (
  dialog: Locator,
  share: Locator,
  title: string,
  prefix: string
) => {
  await expect(dialog).toHaveScreenshot(`${prefix}-focused.png`);
  await dialog.getByRole("heading", { name: title }).click();
  await expect(dialog).toHaveScreenshot(`${prefix}-blurred.png`);
  await share.hover();
  await expect(dialog).toHaveScreenshot(`${prefix}-hover.png`);
};

test.describe(
  "Оформление ошибочной суммы по уроку",
  { tag: ["@visual", "@reports", "@lessons"] },
  () => {
    test.use({ viewport: { width: 1280, height: 900 }, timezoneId: "Europe/Moscow" });

    test("репетитор видит ошибочную долю возврата при фокусе, потере фокуса и наведении", async ({
      page,
      tutor,
    }) => {
      await page.clock.setFixedTime(today);
      const { student } = await createStudentFor(tutor.userId, { name: "Ирина Касаткина" });
      const allocations = [];
      for (const [subject, price, date] of [
        ["MATHEMATICS", 1200, "2025-12-08T12:00:00+03:00"],
        ["PHYSICS", 800, "2025-12-09T12:00:00+03:00"],
      ] as const) {
        const startTime = new Date(date);
        const { lesson } = await createLesson({
          tutorId: tutor.userId,
          studentId: student.id,
          subject,
          startTime,
          endTime: new Date(startTime.getTime() + oneHour),
          status: "COMPLETED",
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
      await apiRequest("/api/payment-receipts", {
        method: "POST",
        token: tutor.token,
        expectStatus: 200,
        body: {
          requestId: randomUUID(),
          studentId: student.id,
          amountKopecks: 200000,
          date: "2025-12-10",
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
      const share = form.getByLabel(/^Возврат за /).first();
      await share.fill("1200,01");
      await captureInvalidShare(form, share, "Возврат", "refund-share");
    });

    test("репетитор видит ошибочную долю исходного поступления и обычную рамку после исправления", async ({
      page,
      tutor,
    }) => {
      await page.clock.setFixedTime(today);
      const name = "Мария Соколова";
      const { student } = await createStudentFor(tutor.userId, { name });
      const startTime = new Date("2025-12-09T12:00:00+03:00");
      const { lesson } = await createLesson({
        tutorId: tutor.userId,
        studentId: student.id,
        startTime,
        endTime: new Date(startTime.getTime() + oneHour),
        status: "COMPLETED",
        price: 1000,
        isPaid: true,
        receivedAmount: 1000,
        paymentDate: null,
      });
      const result = await apiRequest<{ lesson: { updatedAt: string } }>(
        `/api/lessons/${lesson.id}`,
        { token: tutor.token, expectStatus: 200 }
      );
      await apiRequest("/api/payment-receipts/refunds", {
        method: "POST",
        token: tutor.token,
        expectStatus: 200,
        body: {
          kind: "single",
          id: lesson.id,
          lessonId: lesson.id,
          expectedRevision: result.lesson.updatedAt,
          requestId: randomUUID(),
          date: "2025-12-10",
          amountKopecks: 30000,
          allocations: [{ allocationId: lesson.id, amountKopecks: 30000 }],
        },
      });
      await page.goto("/lessons");
      await page.getByRole("tab", { name: "Прошедшие" }).click();
      await page.getByRole("heading", { name, exact: true }).click();
      const lessonDialog = page.getByRole("dialog").filter({ hasText: name });
      await lessonDialog.getByRole("button", { name: "Открыть поступление" }).click();
      const source = page.getByRole("dialog", { name: "Детали поступления" });
      await source.getByRole("button", { name: "Изменить поступление" }).click();
      const edit = page.getByRole("dialog", { name: "Изменить поступление" });
      const share = edit.getByRole("textbox", { name: /Зачтено за/ });
      await share.fill("1000,001");
      await captureInvalidShare(edit, share, "Изменить поступление", "editor-share");
      await share.fill("1000");
      await expect(edit).toHaveScreenshot("editor-share-valid.png");
    });
  }
);
