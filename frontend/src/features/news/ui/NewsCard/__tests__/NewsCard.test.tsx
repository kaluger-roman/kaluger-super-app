import { ThemeProvider } from "@mui/material";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect } from "vitest";

import type { NewsItem } from "@shared";
import { theme } from "@shared";

import { NewsCard } from "../NewsCard";

const renderCard = (overrides: Partial<NewsItem> = {}) => {
  const news = {
    id: "n-1",
    title: "Заголовок",
    summary: "Кратко",
    content: "Полный текст",
    version: "1.0.0",
    publishedAt: "2024-06-15T12:00:00.000Z",
    createdAt: "2024-06-15",
    unread: false,
    ...overrides,
  };
  return render(
    <MemoryRouter>
      <ThemeProvider theme={theme}>
        <NewsCard news={news} featured={false} />
      </ThemeProvider>
    </MemoryRouter>
  );
};

describe("NewsCard", () => {
  it("links the title, localized date and summary to a stable article without full text or missing media", () => {
    renderCard();
    expect(screen.getByRole("link", { name: /Заголовок/ })).toHaveAttribute("href", "/news/n-1");
    expect(screen.getByText(/15 июня 2024/)).toBeVisible();
    expect(screen.getByText("Кратко")).toBeVisible();
    expect(screen.queryByText("Полный текст")).not.toBeInTheDocument();
    expect(screen.queryByText(/Новое|Видео/)).not.toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("shows the unread marker, cover and video label without mounting a player", () => {
    const { container } = renderCard({
      videoFile: "lesson-demo.mp4",
      cover: { file: "demo.jpg", alt: "Обложка" },
      unread: true,
    });
    expect(screen.getByText(/Новое/)).toBeVisible();
    expect(screen.getByText("Видео")).toBeVisible();
    expect(screen.getByRole("img", { name: "Обложка" })).toHaveAttribute(
      "src",
      expect.stringContaining("/news/images/demo.jpg")
    );
    expect(container.querySelector("video")).toBeNull();
  });
});
