import axios from "axios";
import { createEvent } from "effector";

import { API_BASE_URL } from "../config";
import { ADMIN_OVERVIEW_TIMEOUT_MS, ADMIN_TOKEN_KEY } from "./admin.constants";
import type {
  AdminAlertsResponse,
  AdminOverviewResponse,
  AdminSettings,
  BackupSettingsData,
  BackupFileData,
  BackupSettingsFullResponse,
  TestEmailResponse,
} from "./admin.types";

export const adminTokenInvalidated = createEvent();

export const adminApi = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

adminApi.interceptors.request.use((config) => {
  const token = localStorage.getItem(ADMIN_TOKEN_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

adminApi.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    const token = localStorage.getItem(ADMIN_TOKEN_KEY);
    if (
      token &&
      axios.isAxiosError(error) &&
      (error.response?.status === 401 || error.response?.status === 403) &&
      error.config?.headers.get("Authorization") === `Bearer ${token}`
    ) {
      localStorage.removeItem(ADMIN_TOKEN_KEY);
      adminTokenInvalidated();
    }
    return Promise.reject(error);
  }
);

export const adminApiMethods = {
  login: async (email: string, password: string): Promise<{ token: string }> => {
    const response = await adminApi.post("/admin/login", { email, password });
    return response.data;
  },

  getOverview: async (): Promise<AdminOverviewResponse> => {
    const response = await adminApi.get<AdminOverviewResponse>("/admin/overview", {
      timeout: ADMIN_OVERVIEW_TIMEOUT_MS,
    });
    return response.data;
  },

  getBackupSettings: async (): Promise<BackupSettingsFullResponse> => {
    const response = await adminApi.get("/admin/backup/settings");
    return response.data;
  },

  updateBackupSettings: async (data: {
    enabled?: boolean;
    intervalHours?: number;
    maxStorageMb?: number;
  }): Promise<BackupSettingsData> => {
    const response = await adminApi.put("/admin/backup/settings", data);
    return response.data;
  },

  createBackup: async (): Promise<BackupFileData> => {
    const response = await adminApi.post("/admin/backup/create");
    return response.data;
  },

  getAlerts: async (): Promise<AdminAlertsResponse> => {
    const response = await adminApi.get("/admin/alerts");
    return response.data;
  },

  markAlertRead: async (id: string): Promise<AdminAlertsResponse> => {
    const response = await adminApi.post(`/admin/alerts/${encodeURIComponent(id)}/read`);
    return response.data;
  },

  markAllAlertsRead: async (): Promise<AdminAlertsResponse> => {
    const response = await adminApi.post("/admin/alerts/read-all");
    return response.data;
  },

  getAdminSettings: async (): Promise<AdminSettings> => {
    const response = await adminApi.get("/admin/settings");
    return response.data;
  },

  updateAdminSettings: async (data: AdminSettings): Promise<AdminSettings> => {
    const response = await adminApi.put("/admin/settings", data);
    return response.data;
  },

  sendTestEmail: async (): Promise<TestEmailResponse> => {
    const response = await adminApi.post("/admin/settings/test-email");
    return response.data;
  },
};
