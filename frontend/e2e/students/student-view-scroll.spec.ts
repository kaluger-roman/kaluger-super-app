import { expect, test } from "../fixtures";
import { createStudentFor } from "../helpers/db";
import { registerStudentDirect } from "../helpers/student";

test.describe(
  "Просмотр карточки ученика на телефоне",
  { tag: ["@regression", "@students"] },
  () => {
    test.use({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });

    test("репетитор прокручивает карточку и сохраняет доступ к действиям", async ({
      page,
      tutor,
    }) => {
      const studentName = "Анна Смирнова";
      const { student } = await createStudentFor(tutor.userId, {
        name: studentName,
        hourlyRate: 1500,
        phone: "+79991234567",
        notes: "На следующем занятии разберём решение задач из домашней работы. ".repeat(18).trim(),
      });
      await registerStudentDirect(student.id, {
        name: studentName,
        email: `student-view-scroll-${Date.now()}@e2e.local`,
        isEmailVerified: true,
      });

      await page.goto("/students");
      await page.getByRole("heading", { name: studentName, exact: true }).tap();

      const dialog = page.getByRole("dialog");
      const name = dialog.getByRole("heading", { name: studentName });
      await expect(name).toBeInViewport({ ratio: 1 });

      const actions = ["Видеозвонок", "Редактировать", "В архив", "Удалить", "Закрыть"].map(
        (label) => dialog.getByRole("button", { name: label, exact: true })
      );
      for (const action of actions) {
        await expect(action).toBeInViewport({ ratio: 1 });
      }
      await actions[0].focus();
      for (const action of actions.slice(1, 4)) {
        await page.keyboard.press("Tab");
        await expect(action).toBeFocused();
      }
      const positions = await Promise.all(actions.map((action) => action.boundingBox()));
      const [call, edit, archive, remove, close] = positions;
      if (!call || !edit || !archive || !remove || !close) {
        throw new Error("Не удалось определить положение действий карточки");
      }
      expect(call.y).toBe(edit.y);
      expect(archive.y).toBe(remove.y);
      expect(archive.y).toBeGreaterThan(call.y);
      expect(close.y).toBeLessThan(call.y);

      const updated = dialog.getByText(/^Обновлен:/);
      await expect(updated).not.toBeInViewport();
      const bounds = await name.boundingBox();
      if (!bounds) throw new Error("Не удалось определить положение имени ученика");

      const cdp = await page.context().newCDPSession(page);
      try {
        await cdp.send("Input.synthesizeScrollGesture", {
          x: bounds.x + bounds.width / 2,
          y: bounds.y + bounds.height / 2,
          yDistance: -1100,
          gestureSourceType: "touch",
        });
      } finally {
        await cdp.detach();
      }

      await expect(updated).toBeInViewport({ ratio: 1 });
      await expect(name).not.toBeInViewport();
      for (const action of actions) {
        await expect(action).toBeInViewport({ ratio: 1 });
      }
      await expect.poll(async () => (await actions[0].boundingBox())?.y).toBeCloseTo(call.y, 0);

      const closeButton = dialog.getByRole("button", { name: "Закрыть", exact: true });
      await closeButton.focus();
      await page.setViewportSize({ width: 900, height: 667 });
      await expect(closeButton).toHaveText("Закрыть");
      await expect(closeButton).toBeFocused();
      await page.setViewportSize({ width: 375, height: 667 });
      await expect(closeButton).toHaveAttribute("aria-label", "Закрыть");
      await expect(closeButton).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(dialog).toBeHidden();
    });
  }
);
