import type { Page } from "@playwright/test";

import { test, expect } from "../fixtures";
import { API_URL, apiRequest } from "../helpers/api";
import { generateCredentials, seedAuthInBrowser } from "../helpers/auth";
import { installSinkPushManager, sinkPushes } from "../helpers/call";
import {
  createLesson,
  createStudentFor,
  createVerifiedUser,
  getPushSubscriptionsFor,
  getScheduledReminders,
} from "../helpers/db";
import { registerStudentDirect, seedStudentAuthInBrowser } from "../helpers/student";

test.use({
  serviceWorkers: "allow",
});

test.describe("Push-подписка на напоминания об уроках", { tag: ["@regression", "@pwa"] }, () => {
  test("учитель открывает раздел уведомлений в профиле и видит настройки напоминаний", async ({
    page,
    tutor: _tutor,
  }) => {
    await page.goto("/profile");
    await page.getByRole("tab", { name: "Уведомления" }).click();

    await expect(page.getByText("Напоминания об уроках")).toBeVisible();
  });

  test("учитель включает напоминания, и для будущего урока планируется уведомление", async ({
    page,
    context,
    tutor,
  }) => {
    const { student } = await createStudentFor(tutor.userId, {
      name: "Студент напоминаний",
      hourlyRate: 1500,
    });

    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(10, 0, 0, 0);
    const tomorrowEnd = new Date(tomorrow);
    tomorrowEnd.setHours(11, 0, 0, 0);

    const { lesson } = await createLesson({
      tutorId: tutor.userId,
      studentId: student.id,
      startTime: tomorrow,
      endTime: tomorrowEnd,
      status: "SCHEDULED",
      price: 1500,
    });

    const sinkKey = `lesson-reminders-${tutor.userId}`;
    await installSinkPushManager(context, sinkKey);
    // The switches render before the app loads its push key and reminder settings.
    const [vapidResponse] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === "GET" && response.url().endsWith("/api/push/vapid-key")
      ),
      page.waitForResponse(
        (response) =>
          response.request().method() === "GET" && response.url().endsWith("/api/reminder-settings")
      ),
      page.goto("/profile"),
    ]);
    expect(await vapidResponse.json()).toMatchObject({ configured: true });

    await page.getByRole("tab", { name: "Уведомления" }).click();
    const remindersSwitch = page.getByRole("checkbox", { name: "Включить напоминания" });
    await expect(remindersSwitch).not.toBeChecked();
    expect((await getPushSubscriptionsFor(tutor.userId)).subscriptions).toEqual([]);
    expect((await getScheduledReminders(tutor.userId)).reminders).toEqual([]);

    await remindersSwitch.click();
    // The settings response sets checked after the subscription and reminders are persisted.
    await expect(remindersSwitch).toBeChecked();

    const { subscriptions } = await getPushSubscriptionsFor(tutor.userId);
    expect(subscriptions).toEqual([
      expect.objectContaining({ endpoint: `${API_URL}/api/__test__/push-sink/${sinkKey}` }),
    ]);
    const { reminders } = await getScheduledReminders(tutor.userId);
    expect(reminders).toEqual([
      expect.objectContaining({
        lessonId: lesson.id,
        intervalMinutes: 30,
        scheduledAt: new Date(tomorrow.getTime() - 30 * 60 * 1000).toISOString(),
        status: "PENDING",
      }),
    ]);
  });
});

const openSettings = async (page: Page) => {
  await page.goto("/profile");
  await page.getByRole("tab", { name: "Уведомления" }).click();
  const news = page.getByRole("checkbox", { name: "Уведомления о новостях" });
  await expect(news).toBeEnabled();
  return {
    news,
    calls: page.getByRole("checkbox", { name: "Уведомления о входящих звонках" }),
    reminders: page.getByRole("checkbox", { name: "Включить напоминания" }),
    connect: page.getByRole("button", { name: "Подключить это устройство" }),
    connected: page.getByText("Уведомления на этом устройстве включены"),
  };
};

test.describe(
  "Настройка новостей и общая подписка",
  { tag: ["@regression", "@pwa", "@news"] },
  () => {
    test("репетитор сохраняет выбор для других устройств, когда уведомления запрещены", async ({
      page,
      context,
      tutor,
    }) => {
      await installSinkPushManager(context, tutor.userId);
      await context.addInitScript(() => localStorage.setItem("e2eSinkPushPermission", "denied"));
      const { news, connect } = await openSettings(page);
      await expect(news).not.toBeChecked();
      await expect(page.getByText(/Настройка действует для других ваших устройств/)).toBeVisible();
      await news.click();
      await expect(news).toBeChecked();
      await expect(connect).toBeHidden();
      await openSettings(page);
      await expect(news).toBeChecked();
      expect((await getPushSubscriptionsFor(tutor.userId)).subscriptions).toHaveLength(0);
    });

    test("репетитор оставляет по одной категории на двух устройствах и повторяет отключение после сбоя", async ({
      page,
      context,
      browser,
      tutor,
    }) => {
      const first = `first-${tutor.userId}`;
      const second = `second-${tutor.userId}`;
      const verifyDelivery = async (kind: "lesson_reminder" | "incoming_call") => {
        const result = await apiRequest(`/api/__test__/users/${tutor.userId}/check-push`, {
          method: "POST",
          body: { kind },
          expectStatus: 200,
        });
        expect(result).toMatchObject({ sent: 2 });
        for (const key of [first, second]) {
          const pushes = await sinkPushes(key);
          expect(pushes.filter(({ payload }) => payload.data.type === kind)).toHaveLength(1);
        }
      };
      const devices = async () =>
        (await getPushSubscriptionsFor(tutor.userId)).subscriptions
          .map(({ endpoint }) => endpoint)
          .sort();
      await installSinkPushManager(context, first);
      const { news, calls, reminders, connect, connected } = await openSettings(page);
      await news.click();
      await expect(news).toBeChecked();
      await connect.click();
      await expect(connected).toBeVisible();
      await expect(calls).toBeChecked();
      const other = await browser.newContext({ serviceWorkers: "allow" });
      try {
        await installSinkPushManager(other, second);
        const otherPage = await other.newPage();
        await seedAuthInBrowser(otherPage, tutor.token);
        const mobile = await openSettings(otherPage);
        await expect(mobile.news).toBeChecked();
        await mobile.connect.click();
        await expect(mobile.connected).toBeVisible();
        const both = [first, second].map((key) => `${API_URL}/api/__test__/push-sink/${key}`);
        await expect.poll(devices).toEqual(both);
        await expect
          .poll(async () =>
            (await getPushSubscriptionsFor(tutor.userId)).subscriptions.map(
              ({ newsProtocol }) => newsProtocol
            )
          )
          .toEqual([1, 1]);

        await calls.click();
        await expect(calls).not.toBeChecked();
        await expect(news).toBeChecked();
        expect(await devices()).toEqual(both);

        await reminders.click();
        await expect(reminders).toBeChecked();
        await news.click();
        await expect(news).not.toBeChecked();
        await expect(reminders).toBeChecked();
        expect(await devices()).toEqual(both);

        await verifyDelivery("lesson_reminder");
        await calls.click();
        await expect(calls).toBeChecked();
        await reminders.click();
        await expect(reminders).not.toBeChecked();
        await expect(calls).toBeChecked();
        expect(await devices()).toEqual(both);

        await verifyDelivery("incoming_call");
        await page.route("**/api/push/unsubscribe", (route) =>
          route.request().method() === "DELETE"
            ? route.fulfill({ status: 503, json: { error: "Устройство временно недоступно" } })
            : route.continue()
        );
        await calls.click();
        await expect(calls).not.toBeChecked();
        const retry = page.getByRole("button", { name: "Повторить отключение" });
        await expect(retry).toBeVisible();
        expect(await devices()).toEqual(both);
        await page.unroute("**/api/push/unsubscribe");
        await retry.click();
        await expect(retry).toBeHidden();
        await expect.poll(devices).toEqual([both[1]]);
        await news.click();
        await expect(news).toBeChecked();
        await expect(connected).toBeVisible();
        await expect.poll(devices).toEqual(both);
      } finally {
        await other.close();
      }
    });

    test("на общем устройстве подписка переходит к новому репетитору и ученику", async ({
      page,
      context,
      tutor,
    }) => {
      await installSinkPushManager(context, tutor.userId);
      const { news, connect, connected } = await openSettings(page);
      await news.click();
      await connect.click();
      await expect(connected).toBeVisible();
      const current = (await getPushSubscriptionsFor(tutor.userId)).subscriptions;
      expect(current).toHaveLength(1);
      const next = await createVerifiedUser(generateCredentials("next"));
      await apiRequest("/api/reminder-settings", {
        method: "PUT",
        token: next.token,
        body: { newsNotificationsEnabled: true, callNotificationsEnabled: false },
        expectStatus: 200,
      });
      await page.evaluate(
        ({ token }) => {
          sessionStorage.removeItem("appTabSession");
          localStorage.setItem(
            "appSession",
            JSON.stringify({ role: "tutor", token, id: crypto.randomUUID() })
          );
        },
        { token: next.token }
      );
      await openSettings(page);
      await expect(connected).toBeVisible();
      expect((await getPushSubscriptionsFor(tutor.userId)).subscriptions).toEqual([]);
      expect(
        (await getPushSubscriptionsFor(next.user.id)).subscriptions.map(({ endpoint }) => endpoint)
      ).toEqual(current.map(({ endpoint }) => endpoint));

      const { student } = await createStudentFor(next.user.id, { name: "Иван" });
      const studentAccount = await registerStudentDirect(student.id, {
        name: "Иван",
        email: generateCredentials("student").email,
        isEmailVerified: true,
      });
      await seedStudentAuthInBrowser(page, studentAccount.token);
      const [bound] = await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url().endsWith("/api/student-push/subscribe") &&
            response.request().method() === "POST"
        ),
        page.goto("/student/cabinet/schedule"),
      ]);
      expect(bound.ok()).toBe(true);
      await expect(page.getByText("Кабинет ученика")).toBeVisible();
      expect((await getPushSubscriptionsFor(next.user.id)).subscriptions).toEqual([]);
    });
  }
);
