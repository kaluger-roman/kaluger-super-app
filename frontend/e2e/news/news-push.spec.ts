import { test, expect } from "../fixtures";
import { apiRequest } from "../helpers/api";
import { generateCredentials } from "../helpers/auth";
import { seedTutorSinkSubscription, sinkPushes } from "../helpers/call";
import { createVerifiedUser } from "../helpers/db";

test.use({ serviceWorkers: "allow" });

test.describe(
  "Переход из уведомления о новости",
  { tag: ["@regression", "@news", "@pwa", "@auth"] },
  () => {
    test("учитель получает только новостной push на двух устройствах и открывает статью с действующим и завершённым сеансом", async ({
      page,
    }) => {
      const credentials = generateCredentials();
      const { user, token } = await createVerifiedUser(credentials);
      const keys = [`news-phone-${user.id}`, `news-desktop-${user.id}`];
      for (const key of keys) await seedTutorSinkSubscription(user.id, key, 1);
      await apiRequest("/api/reminder-settings", {
        method: "PUT",
        token,
        expectStatus: 200,
        body: { enabled: false, callNotificationsEnabled: false, newsNotificationsEnabled: true },
      });
      const publication = await apiRequest<{
        id: string;
        title: string;
        body: string;
        url: string;
      }>("/api/__test__/news/publish", { method: "POST", body: {} });
      for (const key of keys) {
        await expect
          .poll(() => sinkPushes(key))
          .toMatchObject([
            {
              urgency: "low",
              payload: {
                title: publication.title,
                body: publication.body,
                tag: `news-${publication.id}`,
                data: { type: "news", url: `/news/${publication.id}` },
              },
            },
          ]);
      }
      const [{ payload }] = await sinkPushes(keys[0]);
      const url = payload.data.url;
      await page.goto("/login");
      await page.getByLabel("Email").fill(credentials.email);
      await page.getByLabel("Пароль").fill(credentials.password);
      await page.getByRole("button", { name: "Войти" }).click();
      await expect(page.getByRole("button", { name: "Создать новый урок" })).toBeVisible();
      const confirmed = await page.evaluate(async (path) => {
        const channel = new MessageChannel();
        const confirmation = new Promise((resolve) => {
          channel.port1.onmessage = (event) => resolve(event.data);
        });
        navigator.serviceWorker.dispatchEvent(
          new MessageEvent("message", {
            data: { type: "news_notification_opened", url: path },
            ports: [channel.port2],
          })
        );
        return confirmation;
      }, url);
      expect(confirmed).toBe("opened");
      await expect(page).toHaveURL(url);
      await expect(page.getByRole("heading", { name: publication.title })).toBeVisible();
      await page.route(
        `**/api/news/${publication.id}`,
        (route) => route.fulfill({ status: 401, json: { error: "Сессия истекла" } }),
        { times: 1 }
      );
      await page.reload();
      await page.getByLabel("Email").fill(credentials.email);
      await page.getByLabel("Пароль").fill(credentials.password);
      await page.getByRole("button", { name: "Войти" }).click();
      await expect(page).toHaveURL(url);
      await expect(page.getByRole("heading", { name: publication.title })).toBeVisible();
    });
  }
);
