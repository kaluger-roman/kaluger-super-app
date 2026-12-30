import { useLayoutEffect, useRef } from "react";

import { useGate, useUnit } from "effector-react";
import { useLocation, useSearchParams } from "react-router-dom";

import { newsModel } from "@entities";
import { browserSessionModel } from "@shared";

export const useNewsPage = () => {
  const { key } = useLocation();
  const [params, setParams] = useSearchParams();
  const pages = params.getAll("page");
  const rawPage = pages.length > 1 ? "" : (pages[0] ?? null);
  const page = rawPage && /^\d+$/.test(rawPage) ? rawPage.replace(/^0+/, "") || "1" : "1";
  useGate(newsModel.NewsPageGate, { page });
  const sessionId = useUnit(browserSessionModel.$tutorSessionId);
  const requested = useUnit(newsModel.$requestedPage);
  const result = useUnit(newsModel.$feed);
  const feed = page === requested ? result : null;
  const number = feed?.pagination.page;
  const restored = useRef<string>(undefined);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const pageChanged = useRef(false);

  useLayoutEffect(() => {
    if (!number) return;
    if (rawPage !== null && rawPage !== String(number)) {
      setParams({ page: String(number) }, { replace: true });
      return;
    }
    if (restored.current === key) return;
    restored.current = key;
    const storageKey = `news-card:${sessionId}:${key}`;
    const id = sessionStorage.getItem(storageKey);
    const card = id && document.getElementById(`article-${id}`);
    if (card) {
      card.focus({ preventScroll: true });
      card.scrollIntoView({ block: "center" });
    } else {
      window.scrollTo(0, 0);
      if (pageChanged.current) headingRef.current?.focus({ preventScroll: true });
    }
    pageChanged.current = false;
  }, [number, rawPage, key, sessionId, setParams]);

  return {
    feed,
    headingRef,
    changePage: (value: number) => {
      pageChanged.current = true;
      setParams({ page: String(value) });
    },
  };
};
