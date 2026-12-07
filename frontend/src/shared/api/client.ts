import axios from "axios";

import { API_BASE_URL } from "../config";

export const throwRequestError = (error: unknown): never => {
  throw error;
};

export const createApiClient = () => {
  const client = axios.create({
    baseURL: API_BASE_URL,
    headers: { "Content-Type": "application/json" },
  });
  client.interceptors.request.use(
    (config) => {
      config.headers.set("X-Timezone", Intl.DateTimeFormat().resolvedOptions().timeZone);
      return config;
    },
    throwRequestError,
    { synchronous: true }
  );
  return client;
};

export const publicApi = createApiClient();
