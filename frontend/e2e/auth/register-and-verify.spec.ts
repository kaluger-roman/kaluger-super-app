import type { Page } from "@playwright/test";

import { test, expect } from "../fixtures";
import { generateCredentials, type AuthCredentials } from "../helpers/auth";
import { createStudentFor, createVerifiedUser } from "../helpers/db";
import { waitForMail } from "../helpers/mailbox";
import { registerStudentDirect, STUDENT_PASSWORD } from "../helpers/student";

const registerAndVerifyTutor = async (page: Page, credentials: AuthCredentials) => {
  await page.goto("/register");
  await page.getByLabel(/Имя/).fill(credentials.name);
  await page.getByLabel(/Email/).fill(credentials.email);
  await page.getByLabel(/^Пароль/).fill(credentials.password);
  await page.getByLabel(/^Подтвердите пароль/).fill(credentials.password);
  await page.getByRole("button", { name: "Зарегистрироваться" }).click();

  await expect(page).toHaveURL(/\/verify-email$/);

  const mail = await waitForMail(credentials.email, (m) => Boolean(m.verificationCode));
  if (!mail.verificationCode) throw new Error("Verification email has no code");

  const firstCodeInput = page.getByLabel("Цифра 1 из 6");
  await firstCodeInput.click();
  await firstCodeInput.pressSequentially(mail.verificationCode);

  await expect(page).toHaveURL(/\/(dashboard)?$/);
};

const signInStudent = async (page: Page, email: string) => {
  await page.getByRole("button", { name: "Ученик" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Пароль").fill(STUDENT_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/student\/cabinet\/schedule$/);
  await expect(page.getByRole("heading", { name: "Расписание" })).toBeVisible();
};

test.describe("Регистрация и верификация email", { tag: ["@regression", "@auth"] }, () => {
  test("учитель регистрируется, подтверждает email по коду из письма и попадает на дашборд", async ({
    page,
  }) => {
    await registerAndVerifyTutor(page, generateCredentials("register"));
  });

  test("подтверждение почты преподавателя завершает сессию ученика в соседней вкладке", async ({
    page,
    context,
  }) => {
    const { user } = await createVerifiedUser(generateCredentials("tutor"));
    const studentCredentials = generateCredentials("student");
    const { student } = await createStudentFor(user.id, { name: studentCredentials.name });
    await registerStudentDirect(student.id, {
      name: studentCredentials.name,
      email: studentCredentials.email,
      isEmailVerified: true,
    });

    await page.goto("/login");
    await signInStudent(page, studentCredentials.email);

    const tutorPage = await context.newPage();
    await registerAndVerifyTutor(tutorPage, generateCredentials("register"));

    await page.bringToFront();
    await expect(page.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);

    await tutorPage.bringToFront();
    await expect(tutorPage.getByRole("button", { name: "Создать новый урок" })).toBeVisible();
    await tutorPage.reload();
    await expect(tutorPage).toHaveURL(/\/(dashboard)?$/);
    await expect(tutorPage.getByRole("button", { name: "Создать новый урок" })).toBeVisible();

    const studentProfileRequests: string[] = [];
    tutorPage.on("request", (request) => {
      const { pathname } = new URL(request.url());
      if (pathname === "/api/student-auth/me") studentProfileRequests.push(pathname);
    });

    await page.bringToFront();
    await signInStudent(page, studentCredentials.email);

    await tutorPage.bringToFront();
    await expect(tutorPage).toHaveURL(/\/login$/);
    await expect(tutorPage.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
    await tutorPage.reload();
    await expect(tutorPage).toHaveURL(/\/login$/);
    await expect(tutorPage.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
    expect(studentProfileRequests).toEqual([]);
  });
});
