import type { Locator } from "@playwright/test";

import { expect, test } from "../fixtures";

const readBounds = async (control: Locator) => {
  const bounds = await control.boundingBox();
  if (!bounds) throw new Error("Не удалось определить положение видимого поля");
  return bounds;
};

test.describe(
  "Даты и время уроков на сенсорном экране",
  { tag: ["@regression", "@lessons"] },
  () => {
    test.use({
      viewport: { width: 360, height: 800 },
      isMobile: true,
      hasTouch: true,
      timezoneId: "UTC",
    });

    test.beforeEach(async ({ page, tutor: _tutor }) => {
      await page.goto("/lessons");
    });

    test("репетитор фокусирует секцию времени с размером шрифта для ввода на iOS", async ({
      page,
    }) => {
      await page.getByRole("button", { name: "Создать урок", exact: true }).tap();
      const hours = page
        .getByRole("dialog")
        .getByRole("group", { name: "Время начала", exact: true })
        .getByRole("spinbutton", { name: /^(Hours|Часы)$/ });

      await hours.tap();
      await expect(hours).toBeFocused();
      // iOS uses the editable section's font size to determine focus zoom.
      await expect(hours).toHaveCSS("font-size", "16px");
      const currentHour = Number(await hours.getAttribute("aria-valuenow"));
      const nextHour = (currentHour + 1) % 24;
      await page.keyboard.type(String(nextHour).padStart(2, "0"));
      await expect(hours).toHaveAttribute("aria-valuenow", String(nextHour));
    });

    test("репетитор выбирает период без сдвига полей и видит даты на узком экране", async ({
      page,
    }) => {
      const payment = page.getByRole("group", { name: "Оплата:", exact: true });
      const dateFrom = payment.getByRole("group", { name: "С", exact: true });
      const dateTo = payment.getByRole("group", { name: "По", exact: true });
      const reset = page.getByRole("button", { name: "Сбросить", exact: true });
      const lastPreset = page.getByRole("button", { name: "Пр. месяц", exact: true });

      await expect(dateFrom).toBeVisible();
      await expect(dateTo).toBeVisible();
      await expect(reset).toBeHidden();
      const fromBefore = await readBounds(dateFrom);

      await page.getByRole("button", { name: "Неделя", exact: true }).tap();
      await expect(reset).toBeVisible();
      await expect.poll(async () => (await readBounds(dateFrom)).y).toBe(fromBefore.y);

      const [narrowFrom, narrowTo, narrowPayment, presetBounds, resetBounds] = await Promise.all([
        readBounds(dateFrom),
        readBounds(dateTo),
        readBounds(payment),
        readBounds(lastPreset),
        readBounds(reset),
      ]);
      expect(narrowTo.y).toBeGreaterThan(narrowFrom.y);
      for (const field of [narrowFrom, narrowTo]) {
        expect(field.x).toBeCloseTo(narrowPayment.x, 0);
        expect(field.width).toBeCloseTo(narrowPayment.width, 0);
      }
      expect(resetBounds.y).toBeLessThan(presetBounds.y + presetBounds.height);
      expect(resetBounds.y + resetBounds.height).toBeGreaterThan(presetBounds.y);

      await page.setViewportSize({ width: 430, height: 800 });
      await expect
        .poll(async () => {
          const [from, to, row] = await Promise.all([
            readBounds(dateFrom),
            readBounds(dateTo),
            readBounds(payment),
          ]);
          return {
            sameRow: from.y === to.y,
            equalWidths: Math.abs(from.width - to.width) < 1,
            fillsRow:
              Math.abs(from.x - row.x) < 1 && Math.abs(to.x + to.width - row.x - row.width) < 1,
          };
        })
        .toEqual({ sameRow: true, equalWidths: true, fillsRow: true });

      await reset.tap();
      await expect(reset).toBeHidden();
    });
  }
);
