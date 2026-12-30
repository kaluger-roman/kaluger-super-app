import { ThemeProvider } from "@mui/material";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi } from "vitest";

import { articleModel, newsReadModel } from "@entities";
import { theme } from "@shared";
import type { NewsArticleData } from "@shared";

import { NewsArticle } from "../NewsArticle";

const article: NewsArticleData = {
  id: "example",
  title: "О занятиях",
  version: null,
  summary: "Обновление",
  content: "**Новости**\n\nТекст со **словом** и <img src=x>\n- Один\n- Два\n\nПродолжение",
  unread: true,
  createdAt: "2026-01-15",
  publishedAt: "2026-01-15T12:00:00Z",
  illustrations: [],
};

const illustrated: NewsArticleData = {
  ...article,
  cover: { file: "cover.jpg", alt: "Обложка" },
  illustrations: [
    { file: "one.png", alt: "Первая картинка", caption: "Первая подпись", afterBlock: 3 },
    { file: "two.jpg", alt: "Вторая картинка", caption: "Вторая подпись" },
  ],
  videoFile: "lesson-demo.mp4",
};

const renderArticle = (load = vi.fn().mockResolvedValue(article), save = vi.fn()) => {
  const scope = fork({
    handlers: [
      [articleModel.loadArticleFx, load],
      [newsReadModel.saveReadFx, save],
      [newsReadModel.checkUnreadFx, () => ({ hasUnread: false })],
    ],
  });
  const view = (id: string) => (
    <Provider value={scope}>
      <MemoryRouter>
        <ThemeProvider theme={theme}>
          <NewsArticle key={id} id={id} />
        </ThemeProvider>
      </MemoryRouter>
    </Provider>
  );
  const { rerender } = render(view(article.id));
  return { save, scope, open: (id: string) => rerender(view(id)) };
};

describe("NewsArticle", () => {
  it("renders a legacy article as safe headings, paragraphs, strong text and one list without empty lines or a player", async () => {
    const { save } = renderArticle();
    expect(await screen.findByRole("heading", { level: 1, name: article.title })).toBeVisible();
    expect(screen.getByText(/15 января 2026/)).toBeVisible();
    expect(screen.getByRole("heading", { level: 2, name: "Новости" })).toBeVisible();
    expect(screen.getByText("словом").tagName).toBe("STRONG");
    expect(screen.getByText(/<img src=x>/)).toBeVisible();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByRole("list")).toHaveTextContent("ОдинДва");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getAllByRole("paragraph")).toHaveLength(3);
    expect(screen.queryByLabelText(/Видео/)).not.toBeInTheDocument();
    expect(save).toHaveBeenCalledExactlyOnceWith({ id: article.id });
  });

  it("positions images between list items and at the end, zooms from the keyboard and restores focus", async () => {
    const user = userEvent.setup();
    renderArticle(vi.fn().mockResolvedValue(illustrated));
    expect(await screen.findAllByAltText("Обложка")).toHaveLength(1);
    expect(screen.getAllByRole("list")).toHaveLength(2);
    const before = screen.getByText("Один");
    const middle = screen.getByText("Первая подпись");
    expect(before.compareDocumentPosition(middle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      middle.compareDocumentPosition(screen.getByText("Два")) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      screen.getByText("Продолжение").compareDocumentPosition(screen.getByText("Вторая подпись")) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    const button = screen.getByRole("button", { name: /Увеличить.*Первая картинка/ });
    button.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(screen.getByRole("img", { name: "Первая картинка" })).toHaveAttribute(
      "src",
      expect.stringContaining("/news/images/one.png")
    );
    await user.keyboard("{Escape}");
    await waitFor(() => expect(button).toHaveFocus());
  });

  it("keeps the native video opt-in and retries a broken image or player without hiding text", async () => {
    const user = userEvent.setup();
    renderArticle(vi.fn().mockResolvedValue(illustrated));
    const video = await screen.findByLabelText("Видео: О занятиях");
    expect(video).toHaveAttribute("src", expect.stringContaining("/news/videos/lesson-demo.mp4"));
    expect(video).toHaveAttribute("controls");
    expect(video).toHaveAttribute("playsinline");
    expect(video).toHaveAttribute("preload", "none");
    expect(video).not.toHaveAttribute("autoplay");
    fireEvent.error(video);
    fireEvent.error(screen.getByAltText("Первая картинка"));
    expect(screen.getByText("Продолжение")).toBeVisible();
    expect(screen.getByAltText("Вторая картинка")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Повторить загрузку видео" }));
    await user.click(screen.getByRole("button", { name: "Повторить загрузку изображения" }));
    expect(screen.getByLabelText("Видео: О занятиях")).toBeVisible();
    expect(screen.getByAltText("Первая картинка")).toBeVisible();
  });

  it("loads corrected media after the same open article is refreshed", async () => {
    const first = { ...illustrated, unread: false };
    const corrected = {
      ...first,
      cover: { file: "new-cover.jpg", alt: "Новая обложка" },
      illustrations: [
        { ...illustrated.illustrations[0], file: "replaced.png" },
        illustrated.illustrations[1],
      ],
      videoFile: "corrected.mp4",
    };
    const load = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(corrected);
    const { scope } = renderArticle(load);
    const cover = await screen.findByAltText("Обложка");
    fireEvent.error(cover);
    fireEvent.error(screen.getByAltText("Первая картинка"));
    fireEvent.error(screen.getByLabelText("Видео: О занятиях"));
    expect(screen.getAllByRole("alert")).toHaveLength(3);
    await act(async () => {
      await allSettled(articleModel.refreshArticle, { scope });
    });
    expect(screen.getByAltText("Новая обложка")).toHaveAttribute(
      "src",
      expect.stringContaining("/new-cover.jpg")
    );
    expect(screen.getByAltText("Первая картинка")).toHaveAttribute(
      "src",
      expect.stringContaining("/replaced.png")
    );
    expect(screen.getByLabelText("Видео: О занятиях")).toHaveAttribute(
      "src",
      expect.stringContaining("/corrected.mp4")
    );
    expect(screen.queryAllByRole("alert")).toHaveLength(0);
  });

  it("never marks a missing or failed article read and retries the requested page", async () => {
    const { save } = renderArticle(
      vi
        .fn()
        .mockRejectedValueOnce(new Error("network"))
        .mockRejectedValueOnce({ response: { status: 404 } })
    );
    expect(screen.getByRole("status")).toHaveTextContent("Загрузка");
    await userEvent.click(await screen.findByRole("button", { name: "Попробовать снова" }));
    expect(await screen.findByText("Новость не найдена")).toBeVisible();
    expect(save).not.toHaveBeenCalled();
  });

  it("ignores an earlier article result and lets a tutor retry saving only the displayed article", async () => {
    let finish!: (data: NewsArticleData) => void;
    const load = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          })
      )
      .mockResolvedValueOnce({ ...article, id: "next", title: "Вторая" });
    const { open, save } = renderArticle(
      load,
      vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce(undefined)
    );
    open("next");
    expect(await screen.findByText("Вторая")).toBeVisible();
    finish(article);
    await userEvent.click(await screen.findByRole("button", { name: "Повторить" }));
    expect(screen.getByText("Вторая")).toBeVisible();
    expect(save.mock.calls).toEqual([[{ id: "next" }], [{ id: "next" }]]);
    expect(screen.queryByText("Не удалось сохранить прочтение")).not.toBeInTheDocument();
  });

  it("saves the next article even while the previous write is pending, ignoring a late failure", async () => {
    let fail!: (error: Error) => void;
    const save = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            fail = reject;
          })
      )
      .mockResolvedValueOnce(undefined);
    const load = vi
      .fn()
      .mockResolvedValueOnce(article)
      .mockResolvedValueOnce({ ...article, id: "next", title: "Вторая" });
    const { open, scope } = renderArticle(load, save);
    expect(await screen.findByText(article.title)).toBeVisible();
    open("next");
    expect(await screen.findByText("Вторая")).toBeVisible();
    expect(save.mock.calls).toEqual([[{ id: article.id }], [{ id: "next" }]]);
    await act(async () => {
      fail(new Error("network"));
      await allSettled(scope);
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the failure of a pending read when its article is reopened, and retries it once", async () => {
    let failFirst!: (error: Error) => void;
    const save = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((_, reject) => {
            failFirst = reject;
          })
      )
      .mockResolvedValueOnce(undefined);
    const load = vi.fn().mockImplementation(({ id }) =>
      Promise.resolve({
        ...article,
        id,
        title: id === article.id ? article.title : "Другая новость",
        unread: id === article.id,
      })
    );
    const { open } = renderArticle(load, save);
    expect(await screen.findByText(article.title)).toBeVisible();
    open("other");
    expect(await screen.findByText("Другая новость")).toBeVisible();
    open(article.id);
    expect(await screen.findByText(article.title)).toBeVisible();
    expect(save).toHaveBeenCalledOnce();
    failFirst(new Error("network"));
    await userEvent.click(await screen.findByRole("button", { name: "Повторить" }));
    expect(save.mock.calls).toEqual([[{ id: article.id }], [{ id: article.id }]]);
    await waitFor(() =>
      expect(screen.queryByText("Не удалось сохранить прочтение")).not.toBeInTheDocument()
    );
  });

  it("refreshes the open article and clears an already resolved read error without resending the read", async () => {
    const load = vi
      .fn()
      .mockResolvedValueOnce(article)
      .mockResolvedValueOnce({ ...article, title: "Актуальное название", unread: false });
    const save = vi.fn().mockRejectedValueOnce(new Error("offline"));
    const { scope } = renderArticle(load, save);
    expect(await screen.findByText("Не удалось сохранить прочтение")).toBeVisible();
    await act(async () => {
      await allSettled(articleModel.refreshArticle, { scope });
    });
    expect(screen.getByRole("heading", { level: 1, name: "Актуальное название" })).toBeVisible();
    expect(screen.queryByText("Не удалось сохранить прочтение")).not.toBeInTheDocument();
    expect(save).toHaveBeenCalledOnce();
  });

  it("rejects mixed case of the reserved unread API path", async () => {
    const load = vi.fn().mockResolvedValue(article);
    const { open } = renderArticle(load);
    expect(await screen.findByText(article.title)).toBeVisible();
    open("HAS-UNREAD");
    expect(await screen.findByText("Новость не найдена")).toBeVisible();
    expect(load).toHaveBeenCalledOnce();
  });

  it("does not mark an already read article or treat a reserved API endpoint as an article", async () => {
    const load = vi.fn().mockResolvedValue({ ...article, unread: false });
    const { save, open } = renderArticle(load);
    expect(await screen.findByText(article.title)).toBeVisible();
    open("has-unread");
    expect(await screen.findByText("Новость не найдена")).toBeVisible();
    expect(load).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
  });
});
