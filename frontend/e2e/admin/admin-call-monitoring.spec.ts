import { test, expect } from "../fixtures";
import { issueAdminToken, seedAdminAuthInBrowser } from "../helpers/auth";
import { connectTutorStudentCall } from "../helpers/call";

test.use({ permissions: ["camera", "microphone"] });

test.describe("Мониторинг маршрута звонка в админке", { tag: ["@regression", "@admin"] }, () => {
  test("администратор видит маршрут завершённого прямого звонка", async ({
    page,
    tutor,
    browser,
  }) => {
    const student = await browser.newContext({ permissions: ["camera", "microphone"] });
    const admin = await browser.newContext();
    try {
      const adminPage = await admin.newPage();
      await seedAdminAuthInBrowser(adminPage, await issueAdminToken());
      await adminPage.goto("/admin");
      const routes = adminPage.getByRole("region", {
        name: "Маршруты звонков за последние 7 дней",
      });
      await expect(routes.getByText("Маршрут известен у 0 из 0 звонков")).toBeVisible();
      await adminPage.getByRole("tab", { name: "Бэкапы" }).click();

      let reportedDirect = false;
      page.on("websocket", (socket) => {
        socket.on("framesent", ({ payload }) => {
          if (
            typeof payload === "string" &&
            payload.includes('"type":"call_transport_sample"') &&
            payload.includes('"route":"direct"')
          ) {
            reportedDirect = true;
          }
        });
      });

      const studentName = "Анна Маршрутова";
      const { studentPage } = await connectTutorStudentCall(
        page,
        student,
        tutor.userId,
        studentName,
        "call-monitoring"
      );
      await expect.poll(() => reportedDirect, { timeout: 12_000 }).toBe(true);
      await page.getByRole("button", { name: "Завершить звонок" }).click();
      await expect(studentPage.getByRole("button", { name: "Завершить звонок" })).toBeHidden();

      await page.goto("/call/history");
      await expect(page.getByRole("listitem").filter({ hasText: studentName })).toContainText(
        "Завершён"
      );

      await adminPage.getByRole("tab", { name: "Обзор" }).click();
      await expect(routes.getByText("Маршрут известен у 1 из 1 звонков")).toBeVisible();
      await expect(routes.getByText("Через TURN прошли 0 из 1 звонков")).toBeVisible();
    } finally {
      await Promise.all([student.close(), admin.close()]);
    }
  });
});
