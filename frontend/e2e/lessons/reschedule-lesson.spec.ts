import { test, expect } from "../fixtures";
import { createLesson, createStudentFor, getLessonsFor } from "../helpers/db";

test.describe("Перенос урока", { tag: ["@regression", "@lessons"] }, () => {
  test("учитель меняет время регулярного урока в мобильном окне, отменяет и сохраняет перенос", async ({
    page,
    tutor,
  }) => {
    const { student } = await createStudentFor(tutor.userId, {
      name: "Олег Орлов",
      hourlyRate: 1500,
    });

    const baseStart = new Date();
    baseStart.setDate(baseStart.getDate() + 7);
    baseStart.setHours(14, 0, 0, 0);

    const dayMs = 24 * 60 * 60 * 1000;
    const weekMs = 7 * dayMs;
    const hourMs = 60 * 60 * 1000;

    await createLesson({
      tutorId: tutor.userId,
      studentId: student.id,
      startTime: baseStart,
      endTime: new Date(baseStart.getTime() + hourMs),
      price: 1500,
      status: "SCHEDULED",
      isRecurring: true,
    });

    const secondStart = new Date(baseStart.getTime() + weekMs);
    const { lesson: second } = await createLesson({
      tutorId: tutor.userId,
      studentId: student.id,
      startTime: secondStart,
      endTime: new Date(secondStart.getTime() + hourMs),
      price: 1500,
      status: "SCHEDULED",
      isRecurring: true,
    });

    const thirdStart = new Date(baseStart.getTime() + 2 * weekMs);
    await createLesson({
      tutorId: tutor.userId,
      studentId: student.id,
      startTime: thirdStart,
      endTime: new Date(thirdStart.getTime() + hourMs),
      price: 1500,
      status: "SCHEDULED",
      isRecurring: true,
    });

    await page.goto("/lessons");

    const cards = page.getByRole("heading", { name: /Олег Орлов/ });
    await cards.nth(1).click();

    const viewDialog = page.getByRole("dialog").first();
    await viewDialog.getByRole("button", { name: "Перенести" }).click();

    await page.setViewportSize({ width: 320, height: 667 });
    const rescheduleDialog = page.getByRole("dialog", { name: /Перенести урок/ });
    const cancel = rescheduleDialog.getByRole("button", { name: "Отмена", exact: true });
    const submit = rescheduleDialog.getByRole("button", { name: "Перенести урок", exact: true });
    const startMinutes = rescheduleDialog
      .getByRole("group", { name: "Новое время начала" })
      .getByRole("spinbutton")
      .last();
    await expect(cancel).toBeInViewport({ ratio: 1 });
    await expect(submit).toBeInViewport({ ratio: 1 });
    await expect
      .poll(async () => {
        const [cancelBounds, submitBounds] = await Promise.all([
          cancel.boundingBox(),
          submit.boundingBox(),
        ]);
        return cancelBounds !== null && submitBounds !== null && cancelBounds.y === submitBounds.y;
      })
      .toBe(true);
    await startMinutes.press("ArrowUp");
    await expect(startMinutes).toHaveAttribute("aria-valuenow", "1");
    await cancel.click();
    await expect(rescheduleDialog).toBeHidden();

    const { lessons: afterCancel } = await getLessonsFor(tutor.userId);
    const unchanged = afterCancel.find((lesson) => lesson.id === second.id);
    expect(unchanged?.status).toBe("SCHEDULED");
    expect(unchanged?.startTime).toBe(secondStart.toISOString());

    await viewDialog.getByRole("button", { name: "Перенести", exact: true }).click();
    await expect(startMinutes).toHaveAttribute("aria-valuenow", "0");
    await startMinutes.press("ArrowUp");
    await expect(startMinutes).toHaveAttribute("aria-valuenow", "1");
    await submit.click();
    await expect(rescheduleDialog).toBeHidden();

    const { lessons } = await getLessonsFor(tutor.userId);
    const updated = lessons.find((l) => l.id === second.id);
    expect(updated?.status).toBe("RESCHEDULED");
    expect(updated?.startTime).toBe(new Date(secondStart.getTime() + 60_000).toISOString());
  });
});
