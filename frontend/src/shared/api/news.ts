import { API_BASE_URL } from "../config";
import type { NewsArticleData, NewsListResponse } from "../types";
import { api } from "./base";

export const newsApi = {
  getAll: async (page: string, limit: number): Promise<NewsListResponse> => {
    const response = await api.get<NewsListResponse>("/news", { params: { page, limit } });
    return response.data;
  },

  getArticle: async (id: string): Promise<NewsArticleData> => {
    const response = await api.get<NewsArticleData>(`/news/${encodeURIComponent(id)}`);
    return response.data;
  },

  hasUnread: async (): Promise<{ hasUnread: boolean }> => {
    const response = await api.get<{ hasUnread: boolean }>("/news/has-unread");
    return response.data;
  },

  markRead: async (): Promise<void> => {
    await api.post("/news/mark-read", { all: true });
  },

  markArticleRead: async (id: string): Promise<void> => {
    await api.post(`/news/${encodeURIComponent(id)}/read`);
  },

  imageUrl: (file: string) => `${API_BASE_URL}/news/images/${encodeURIComponent(file)}`,
  videoUrl: (file: string) => `${API_BASE_URL}/news/videos/${encodeURIComponent(file)}`,
};
