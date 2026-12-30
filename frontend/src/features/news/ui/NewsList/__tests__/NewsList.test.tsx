import { ThemeProvider } from "@mui/material";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fork } from "effector";
import { Provider } from "effector-react";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi } from "vitest";

import { newsModel } from "@entities";
import { theme } from "@shared";

import { NewsList } from "../NewsList";

const feed = (titles: string[], page = 1, total = titles.length) => ({
  news: titles.map((title) => ({
    id: title,
    title,
    summary: "Анонс",
    content: "Текст",
    version: null,
    publishedAt: "2024-06-15",
    createdAt: "2024-06-15",
    unread: false,
  })),
  pagination: { page, limit: 12, total, totalPages: Math.ceil(total / 12) },
  unreadCount: 0,
});

const mount = (handler: ReturnType<typeof vi.fn>, path = "/news") => {
  const scope = fork({ handlers: [[newsModel.loadNewsFx, handler]] });
  render(
    <MemoryRouter initialEntries={[path]}>
      <Provider value={scope}>
        <ThemeProvider theme={theme}>
          <NewsList />
        </ThemeProvider>
      </Provider>
    </MemoryRouter>
  );
};

describe("NewsList", () => {
  it("distinguishes empty from loading and hides pagination", async () => {
    mount(vi.fn().mockResolvedValue(feed([])));
    expect(screen.getByRole("status")).toHaveTextContent("Загрузка");
    expect(screen.queryByText("Пока нет новостей")).not.toBeInTheDocument();
    expect(await screen.findByText("Пока нет новостей")).toBeVisible();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it.each([
    { query: "?page=02", page: 2 },
    { query: "?page=000", page: 1 },
    { query: "?page=3&page=2", page: 1 },
    { query: "?page=3.0", page: 1 },
  ])("normalizes $query using the same decimal rules as the API", async ({ query, page }) => {
    const load = vi.fn().mockResolvedValue(feed(["Entry"], page, 27));
    mount(load, "/news" + query);
    expect(await screen.findByText("Entry")).toBeVisible();
    expect(load).toHaveBeenCalledExactlyOnceWith({ page: String(page) });
  });

  it("renders a link for every card on a single page", async () => {
    mount(vi.fn().mockResolvedValue(feed(["First", "Second"])));
    expect(await screen.findAllByRole("link")).toHaveLength(2);
    expect(screen.getByText("First")).toBeVisible();
    expect(screen.getByText("Second")).toBeVisible();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("retries a failed page and supports numbered keyboard navigation with unavailable directions disabled", async () => {
    const user = userEvent.setup();
    mount(
      vi
        .fn()
        .mockRejectedValueOnce(new Error("network"))
        .mockResolvedValueOnce(feed(["First"], 1, 13))
        .mockResolvedValueOnce(feed(["Last"], 2, 13))
    );
    await user.click(await screen.findByRole("button", { name: "Попробовать снова" }));
    expect(await screen.findByRole("button", { name: "Предыдущая страница" })).toBeDisabled();
    const next = screen.getByRole("button", { name: "Страница 2" });
    act(() => next.focus());
    await user.keyboard("{Enter}");
    expect(await screen.findByText("Last")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Новости" })).toHaveFocus();
    expect(screen.queryByText("First")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Следующая страница" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Страница 2" })).toHaveAttribute(
      "aria-current",
      "page"
    );
  });
});
