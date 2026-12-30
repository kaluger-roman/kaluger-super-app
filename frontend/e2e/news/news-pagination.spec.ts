import { test, expect } from "../fixtures";
import { seedNews } from "../helpers/db";

test.describe("Пагинация ленты новостей", { tag: ["@regression", "@news"] }, () => {
  test("учитель проходит 12/12/3 без пропусков и возвращается к карточке обеими кнопками назад", async ({
    page,
    tutor: _tutor,
  }) => {
    const items = Array.from({ length: 27 }, (_, i) => ({
      title: `Новость №${String(i + 1).padStart(2, "0")}`,
      content: `Текст ${i + 1}`,
    }));
    await seedNews(items);
    const titles = page.getByRole("heading", { name: /Новость №/ });
    const expected = items.map((item) => item.title);
    await page.goto("/news");
    await expect(titles).toHaveText(expected.slice(0, 12));
    await expect(page.getByRole("button", { name: "Предыдущая страница" })).toBeDisabled();
    await page.getByRole("button", { name: "Следующая страница" }).click();
    await expect(titles).toHaveText(expected.slice(12, 24));
    const card = page.getByRole("link", { name: /Новость №23/ });
    for (const back of [
      () => page.goBack(),
      () => page.getByRole("button", { name: "Все новости" }).click(),
    ]) {
      await card.click();
      await expect(page.getByRole("heading", { name: "Новость №23" })).toBeVisible();
      await back();
      await expect(page).toHaveURL(/\/news\?page=2$/);
      await expect(card).toBeFocused();
      await expect(card).toBeInViewport();
    }
    await page.getByRole("button", { name: "Страница 3" }).click();
    await expect(titles).toHaveText(expected.slice(24));
    await expect(page).toHaveURL(/\/news\?page=3$/);
    await page.reload();
    await expect(titles).toHaveText(expected.slice(24));
    await expect(page.getByRole("button", { name: "Следующая страница" })).toBeDisabled();
    await page.goto("/news?page=99999999999999999999");
    await expect(page).toHaveURL(/\/news\?page=3$/);
    await expect(titles).toHaveText(expected.slice(24));
    await page.goto("/news?page=1.5");
    await expect(titles).toHaveText(expected.slice(0, 12));
    await expect(page).toHaveURL(/\/news\?page=1$/);
  });
});
