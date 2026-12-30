import { allSettled, fork } from "effector";
import { beforeEach, describe, it, expect, vi } from "vitest";

import type { NewsListResponse } from "@shared";
import { browserSessionModel, newsApi } from "@shared";

import * as newsModel from "../news.model";
import * as newsReadModel from "../newsRead.model";

vi.mock("@shared", async () => ({
  ...(await vi.importActual("@shared")),
  newsApi: { getAll: vi.fn(), hasUnread: vi.fn(), markRead: vi.fn() },
}));

const response = (page: number, unreadCount = 1): NewsListResponse => ({
  news: [
    {
      id: String(page),
      title: "Заголовок",
      content: "Текст",
      summary: "Анонс",
      unread: unreadCount > 0,
      version: null,
      publishedAt: "2024-06-15",
      createdAt: "2024-06-15",
    },
  ],
  pagination: { page, limit: 12, total: 27, totalPages: 3 },
  unreadCount,
});

describe("news.model", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("requests twelve, preserves unread status on entry and replaces each page in both directions", async () => {
    const scope = fork();
    for (const page of [1, 2, 1]) {
      vi.mocked(newsApi.getAll).mockResolvedValueOnce(response(page));
      await allSettled(newsModel.NewsPageGate.open, { scope, params: { page: String(page) } });
      expect(newsApi.getAll).toHaveBeenLastCalledWith(String(page), 12);
      expect(scope.getState(newsModel.$feed)).toEqual(response(page));
    }
    expect(scope.getState(newsReadModel.$hasUnread)).toBe(true);
    expect(newsApi.markRead).not.toHaveBeenCalled();
  });

  it.each(["success", "failure"])(
    "ignores stale %s after navigating to another page",
    async (outcome) => {
      let finish!: () => void;
      vi.mocked(newsApi.getAll)
        .mockImplementationOnce(
          () =>
            new Promise((resolve, reject) => {
              finish = () =>
                outcome === "success" ? resolve(response(1)) : reject(new Error("network"));
            })
        )
        .mockResolvedValueOnce(response(2));
      const scope = fork();
      const first = allSettled(newsModel.NewsPageGate.open, { scope, params: { page: "1" } });
      expect(scope.getState(newsModel.$isNewsLoading)).toBe(true);
      const second = allSettled(newsModel.NewsPageGate.open, { scope, params: { page: "2" } });
      await vi.waitFor(() => expect(scope.getState(newsModel.$feed)).toEqual(response(2)));
      expect(scope.getState(newsModel.$isNewsLoading)).toBe(false);
      finish();
      await Promise.all([first, second]);
      expect(scope.getState(newsModel.$feed)).toEqual(response(2));
      expect(scope.getState(newsModel.$loadFailed)).toBe(false);
    }
  );

  it("drops pending results and unread state when the session ends", async () => {
    const scope = fork();
    vi.mocked(newsApi.getAll).mockResolvedValue(response(2));
    vi.mocked(newsApi.hasUnread).mockResolvedValue({ hasUnread: true });
    await Promise.all([
      allSettled(newsModel.NewsPageGate.open, { scope, params: { page: "2" } }),
      allSettled(newsReadModel.checkUnread, { scope }),
      allSettled(browserSessionModel.sessionEnded, { scope, params: "tutor" }),
    ]);
    expect(scope.getState(newsModel.$feed)).toBeNull();
    expect(scope.getState(newsReadModel.$hasUnread)).toBe(false);
  });

  it("keeps the badge on write failure, retries explicitly and reloads the actual read status", async () => {
    const scope = fork();
    vi.mocked(newsApi.hasUnread)
      .mockResolvedValueOnce({ hasUnread: true })
      .mockResolvedValueOnce({ hasUnread: false });
    vi.mocked(newsApi.markRead)
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce(undefined);
    await allSettled(newsReadModel.checkUnread, { scope });
    await allSettled(newsReadModel.markAllRead, { scope });
    expect(scope.getState(newsReadModel.$hasUnread)).toBe(true);
    expect(scope.getState(newsReadModel.$readError)).toBe("all");
    await allSettled(newsReadModel.markAllRead, { scope });
    expect(scope.getState(newsReadModel.$readError)).toBeNull();
    expect(scope.getState(newsReadModel.$hasUnread)).toBe(false);
  });

  it("refreshes the unread badge when an earlier article is saved after a later one", async () => {
    let finishFirst!: () => void;
    const save = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finishFirst = resolve;
          })
      )
      .mockResolvedValueOnce(undefined);
    const check = vi
      .fn()
      .mockResolvedValueOnce({ hasUnread: true })
      .mockResolvedValueOnce({ hasUnread: false });
    const scope = fork({
      handlers: [
        [newsReadModel.saveReadFx, save],
        [newsReadModel.checkUnreadFx, check],
      ],
    });
    const first = allSettled(newsReadModel.markArticleRead, { scope, params: "first" });
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    const second = allSettled(newsReadModel.markArticleRead, { scope, params: "second" });
    await vi.waitFor(() => expect(scope.getState(newsReadModel.$hasUnread)).toBe(true));
    finishFirst();
    await Promise.all([first, second]);
    expect(check).toHaveBeenCalledTimes(2);
    expect(scope.getState(newsReadModel.$hasUnread)).toBe(false);
  });
});
