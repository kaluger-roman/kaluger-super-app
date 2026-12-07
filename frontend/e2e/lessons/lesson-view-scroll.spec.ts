import type { Page } from "@playwright/test";

import { expect, test } from "../fixtures";
import { createLesson, createStudentFor, seedCallRecord } from "../helpers/db";
import { registerStudentDirect } from "../helpers/student";

const HOUR_MS = 60 * 60 * 1000;

const swipeUp = async (page: Page, x: number, y: number, distance: number) => {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("Input.synthesizeScrollGesture", {
      x,
      y,
      yDistance: -distance,
      gestureSourceType: "touch",
    });
  } finally {
    await cdp.detach();
  }
};

test.describe("Просмотр урока на сенсорном экране", { tag: ["@regression", "@lessons"] }, () => {
  test.use({
    viewport: { width: 320, height: 667 },
    isMobile: true,
    hasTouch: true,
    timezoneId: "Europe/Moscow",
  });

  test("репетитор сразу видит время начала и прокручивает звонки, сохраняя доступ к действиям", async ({
    page,
    tutor,
  }) => {
    const studentName = "Анна Смирнова";
    const { student } = await createStudentFor(tutor.userId, {
      name: studentName,
      hourlyRate: 2000,
    });
    await registerStudentDirect(student.id, {
      name: studentName,
      email: `lesson-view-scroll-${Date.now()}@e2e.local`,
      isEmailVerified: true,
    });
    const startTime = new Date(Date.now() + 24 * HOUR_MS);
    const { lesson } = await createLesson({
      tutorId: tutor.userId,
      studentId: student.id,
      startTime,
      endTime: new Date(startTime.getTime() + HOUR_MS),
      price: 2000,
      lessonType: "EGE",
      status: "SCHEDULED",
    });

    for (const durationSeconds of [114, 83, 54]) {
      await seedCallRecord({
        tutorId: tutor.userId,
        studentId: student.id,
        lessonId: lesson.id,
        status: "COMPLETED",
        durationSeconds,
      });
    }

    await page.goto("/lessons");
    await page.getByRole("heading", { name: studentName, exact: true }).tap();

    const dialog = page.getByRole("dialog");
    const start = dialog.getByText(/^Начало:/);
    await expect(start).toBeInViewport({ ratio: 1 });

    const actions = [
      "Позвонить",
      "Редактировать",
      "Перенести",
      "Отменить",
      "Удалить",
      "Закрыть",
    ].map((name) => dialog.getByRole("button", { name, exact: true }));
    for (const action of actions) {
      await expect(action).toBeInViewport({ ratio: 1 });
    }
    const [call] = actions;
    const callBounds = await call.boundingBox();
    if (!callBounds) throw new Error("Не удалось определить положение кнопки звонка");

    const calls = dialog.getByRole("list", { name: "Звонки по уроку" }).getByRole("listitem");
    await expect(calls).toHaveCount(3);
    const lastCall = calls.last();
    await expect(lastCall).not.toBeInViewport({ ratio: 1 });

    const bounds = await start.boundingBox();
    if (!bounds) throw new Error("Не удалось определить положение строки времени начала");
    await swipeUp(page, bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, 225);

    await expect(lastCall).toBeInViewport({ ratio: 1 });
    for (const action of actions) {
      await expect(action).toBeInViewport({ ratio: 1 });
    }
    await expect.poll(async () => (await call.boundingBox())?.y).toBeCloseTo(callBounds.y, 0);

    const close = dialog.getByRole("button", { name: "Закрыть", exact: true });
    await close.focus();
    await page.setViewportSize({ width: 900, height: 667 });
    await expect(close).toHaveText("Закрыть");
    await expect(close).toBeFocused();
    await page.setViewportSize({ width: 320, height: 667 });
    await expect(close).toHaveAttribute("aria-label", "Закрыть");
    await expect(close).toBeFocused();

    await page.setViewportSize({ width: 320, height: 128 });
    const deleteAction = dialog.getByRole("button", { name: "Удалить", exact: true });
    await expect(deleteAction).not.toBeInViewport({ ratio: 1 });
    const shortCallBounds = await call.boundingBox();
    if (!shortCallBounds) throw new Error("Не удалось определить видимую часть панели");
    await swipeUp(page, shortCallBounds.x + shortCallBounds.width / 2, shortCallBounds.y + 4, 140);
    await expect(deleteAction).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 320, height: 667 });

    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
  });
});
