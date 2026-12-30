import { test, expect } from "../fixtures";
import { apiRequest } from "../helpers/api";
import { seedAuthInBrowser } from "../helpers/auth";
import { seedNews } from "../helpers/db";

test.describe("Лента новостей", { tag: ["@regression", "@news"] }, () => {
  test("учитель сохраняет признак при входе и ошибке, повторяет чтение одной статьи и отмечает все страницы на двух устройствах", async ({
    page,
    tutor,
    browser,
  }) => {
    const { items } = await seedNews(
      Array.from({ length: 13 }, (_, i) => ({
        title: `Релиз №${i + 1}`,
        content: `Текст №${i + 1}`,
      }))
    );
    const hasUnread = async () =>
      (await apiRequest<{ hasUnread: boolean }>("/api/news/has-unread", { token: tutor.token }))
        .hasUnread;
    await page.goto("/");
    await page.getByRole("button", { name: "Открыть меню" }).click();
    await page.getByRole("button", { name: "Новости, есть непрочитанные" }).click();
    for (const { title } of items.slice(0, 12))
      await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    await expect(page.getByText("13 новых")).toBeVisible();
    expect(await hasUnread()).toBe(true);
    await page.route(
      `**/api/news/${items[0].id}/read`,
      (route) => route.fulfill({ status: 500, json: { error: "Ошибка сохранения" } }),
      { times: 1 }
    );
    await page
      .getByRole("link", { name: /Релиз №1\D/ })
      .first()
      .click();
    await expect(page.getByText("Не удалось сохранить прочтение")).toBeVisible();
    const before = await apiRequest<{ unreadCount: number }>("/api/news", { token: tutor.token });
    expect(before.unreadCount).toBe(13);
    const saved = page.waitForResponse(
      (response) => response.url().endsWith(`/news/${items[0].id}/read`) && response.ok()
    );
    await page.getByRole("button", { name: "Повторить" }).click();
    await saved;
    await page.getByRole("button", { name: "Все новости" }).click();
    await expect(page.getByText("12 новых")).toBeVisible();
    await expect(page.getByText(/Новое/)).toHaveCount(11);
    const second = await browser.newPage();
    try {
      await seedAuthInBrowser(second, tutor.token);
      await second.goto(new URL("/news?page=2", page.url()).href);
      await expect(second.getByText("12 новых")).toBeVisible();
      await expect(second.getByText(/Новое/)).toHaveCount(1);
      await second.getByRole("button", { name: "Отметить все прочитанными" }).click();
      await expect(second.getByText("От новых к старым")).toBeVisible();
      expect(await hasUnread()).toBe(false);
      await page.bringToFront();
      await page.reload();
      await expect(page.getByText("От новых к старым")).toBeVisible();
      await expect(page.getByText(/Новое/)).toHaveCount(0);
      await seedNews([{ title: "Следующая публикация", content: "Новый текст" }]);
      await page.reload();
      await expect(page.getByText("1 новая")).toBeVisible();
      expect(await hasUnread()).toBe(true);
    } finally {
      await second.close();
    }
  });
});
