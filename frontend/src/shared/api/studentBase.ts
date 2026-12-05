import axios from "axios";

import { expireStudentSession, getStudentToken } from "../auth";
import { API_BASE_URL } from "../config";

export const studentApi = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

studentApi.interceptors.request.use((config) => {
  const token = getStudentToken();
  if (token && !config.headers.has("Authorization")) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  config.headers["X-Timezone"] = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return config;
});

studentApi.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (error.response?.status === 401) {
      const authorization = error.config?.headers?.Authorization;
      const token =
        typeof authorization === "string" && authorization.startsWith("Bearer ")
          ? authorization.slice(7)
          : null;
      await expireStudentSession(token).catch(() => undefined);
    }
    throw error;
  }
);

// publicApi — без авторизационных заголовков, для эндпоинтов вроде
// /api/student-invitations/validate/:token и /api/student-auth/register.
export const publicApi = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});
