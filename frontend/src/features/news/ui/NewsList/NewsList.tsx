import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import { Alert, Button, Pagination } from "@mui/material";
import { useUnit } from "effector-react";

import { newsModel, newsReadModel } from "@entities";
import { pluralize } from "@shared";

import { NewsCard } from "../NewsCard";
import { useNewsPage } from "./NewsList.hooks";
import * as Styled from "./NewsList.styled";

export const NewsList = () => {
  const { feed, changePage, headingRef } = useNewsPage();
  const failed = useUnit(newsModel.$loadFailed);
  const saving = useUnit(newsReadModel.$saving);
  const readError = useUnit(newsReadModel.$readError);
  const actions = useUnit({ retry: newsModel.retry, readAll: newsReadModel.markAllRead });
  const pagination = feed?.pagination;
  return (
    <Styled.Wrap>
      <Styled.Header>
        <Styled.Title ref={headingRef} tabIndex={-1}>
          Новости
        </Styled.Title>
        <Button
          startIcon={<CheckCircleOutlineIcon />}
          onClick={actions.readAll}
          aria-label="Отметить все прочитанными"
          disabled={!feed?.unreadCount || saving || failed}
        >
          Отметить всё прочитанным
        </Button>
      </Styled.Header>
      {readError === "all" && (
        <Alert severity="error" action={<Button onClick={actions.readAll}>Повторить</Button>}>
          Не удалось отметить новости прочитанными
        </Alert>
      )}
      {failed ? (
        <Styled.Empty role="alert">
          <Styled.EmptyIcon>!</Styled.EmptyIcon>
          <h2>Не удалось загрузить новости</h2>
          <p>Проверьте подключение и попробуйте ещё раз.</p>
          <Button variant="outlined" onClick={actions.retry}>
            Попробовать снова
          </Button>
        </Styled.Empty>
      ) : !feed ? (
        <p role="status">Загрузка новостей…</p>
      ) : feed.news.length === 0 ? (
        <Styled.Empty>
          <Styled.EmptyIcon>✦</Styled.EmptyIcon>
          <h2>Пока нет новостей</h2>
          <p>Здесь появятся рассказы о новых возможностях приложения.</p>
        </Styled.Empty>
      ) : (
        <>
          <Styled.SectionLine>
            <span>
              {feed.unreadCount
                ? pluralize(feed.unreadCount, ["новая", "новых", "новых"])
                : "От новых к старым"}
            </span>
          </Styled.SectionLine>
          <Styled.Grid>
            {feed.news.map((item, index) => (
              <NewsCard
                key={item.id}
                news={item}
                featured={pagination?.page === 1 && index === 0}
              />
            ))}
          </Styled.Grid>
          {pagination && pagination.totalPages > 1 && (
            <Styled.PaginationRow>
              <span>
                Страница {pagination.page} из {pagination.totalPages} ·{" "}
                {pluralize(pagination.total, ["новость", "новости", "новостей"])}
              </span>
              <Pagination
                aria-label="Страницы новостей"
                count={pagination.totalPages}
                page={pagination.page}
                color="primary"
                siblingCount={0}
                getItemAriaLabel={(type, value) =>
                  type === "next"
                    ? "Следующая страница"
                    : type === "previous"
                      ? "Предыдущая страница"
                      : `Страница ${value}`
                }
                onChange={(_, value) => changePage(value)}
              />
            </Styled.PaginationRow>
          )}
        </>
      )}
    </Styled.Wrap>
  );
};
