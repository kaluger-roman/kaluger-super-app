import { test, expect } from "../fixtures";
import { API_URL } from "../helpers/api";
import { installSinkPushManager } from "../helpers/call";
import {
  createLesson,
  createStudentFor,
  getPushSubscriptionsFor,
  getScheduledReminders,
} from "../helpers/db";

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
