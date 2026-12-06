const AUTH_PAGES = [
  "/login",
  "/register",
  "/verify-email",
  "/forgot-password",
  "/reset-password",
  "/admin",
];
export const isPublicAuthPage = (pathname: string): boolean =>
  AUTH_PAGES.includes(pathname) || pathname.startsWith("/student-invite/");

export const SESSION_REPLACED_KEY = "sessionReplacedInThisTab";

export const SESSION_STORAGE_KEY = "appSession";
export const TUTOR_TOKEN_KEY = "authToken";
export const STUDENT_TOKEN_KEY = "studentToken";
