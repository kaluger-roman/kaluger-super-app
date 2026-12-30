import { test, expect } from "../fixtures";
import { fetchVerificationCode, generateCredentials, registerViaApi } from "../helpers/auth";
import { createStudentFor, createVerifiedUser, seedNews } from "../helpers/db";
import { registerStudentDirect, seedStudentAuthInBrowser } from "../helpers/student";

test.describe("Полная новость", { tag: ["@regression", "@news", "@auth"] }, () => {
  test("учитель открывает статью, увеличивает иллюстрацию с клавиатуры и возвращается к чтению", async ({
    page,
    tutor: _tutor,
  }) => {
    const {
      items: [item],
    } = await seedNews([
      {
        title: "Снимки экрана",
        content: "Откройте урок\n- Нажмите кнопку",
        summary: "Два примера",
        illustrated: true,
      },
    ]);
    await page.goto("/news");
    await page.getByRole("link", { name: /Снимки экрана/ }).press("Enter");
    await expect(page).toHaveURL(`/news/${item.id}`);
    const image = page.getByRole("button", { name: /Увеличить.*Первый пример/ });
    await expect(page.getByText("Первая иллюстрация")).toBeVisible();
    await expect(page.getByText("Вторая иллюстрация")).toBeVisible();
    await image.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("img", { name: "Первый пример" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(image).toBeFocused();
    await page.reload();
    await expect(page.getByText("Нажмите кнопку")).toBeVisible();
    await page.goto("/news/not-found");
    await expect(page.getByRole("heading", { name: "Новость не найдена" })).toBeVisible();
    await page.getByRole("button", { name: "Вернуться к новостям" }).click();
    await expect(page.getByRole("link", { name: /Снимки экрана/ })).toBeVisible();
  });

  test("учитель открывает прямую ссылку, входит и подтверждает email с возвратом к статье", async ({
    page,
  }) => {
    const credentials = generateCredentials();
    await registerViaApi(credentials);
    const {
      items: [item],
    } = await seedNews([{ title: "Материал", content: "Полный текст" }]);
    await page.goto(`/news/${item.id}`);
    await page.getByLabel("Email").fill(credentials.email);
    await page.getByLabel("Пароль").fill(credentials.password);
    await page.getByRole("button", { name: "Войти" }).click();
    const code = await fetchVerificationCode(credentials.email);
    await page.getByLabel("Цифра 1 из 6").pressSequentially(code);
    await expect(page).toHaveURL(`/news/${item.id}`);
    await expect(page.getByRole("heading", { name: "Материал" })).toBeVisible();
    await page.getByRole("button", { name: "Все новости" }).click();
    await expect(page).toHaveURL("/news");
  });

  test("ученик не получает текст ни по прямому адресу, ни через раздел", async ({ page }) => {
    const { user } = await createVerifiedUser(generateCredentials());
    const { student } = await createStudentFor(user.id, { name: "Ученик" });
    const { token } = await registerStudentDirect(student.id, {
      ...generateCredentials("student"),
      isEmailVerified: true,
    });
    await seedStudentAuthInBrowser(page, token);
    const {
      items: [item],
    } = await seedNews([{ title: "Для репетитора", content: "Текст" }]);
    const requests: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api/news")) requests.push(request.url());
    });
    for (const url of ["/news", `/news/${item.id}`]) {
      await page.goto(url);
      await expect(page).toHaveURL(/\/(login|student\/cabinet\/schedule)$/);
      await expect(page.getByText("Для репетитора")).toHaveCount(0);
    }
    expect(requests).toEqual([]);
  });
});
