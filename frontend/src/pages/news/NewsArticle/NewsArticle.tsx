import { useLayoutEffect } from "react";

import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import PlayCircleOutlineIcon from "@mui/icons-material/PlayCircleOutline";
import { Alert, Button } from "@mui/material";
import { useGate, useUnit } from "effector-react";
import { useLocation, useNavigate } from "react-router-dom";

import { articleModel, newsReadModel } from "@entities";
import { browserSessionModel, formatDateLong } from "@shared";

import * as Styled from "./NewsArticle.styled";
import { NewsContent } from "../NewsContent";
import { NewsPicture } from "../NewsPicture";

export const NewsArticle = ({ id }: { id: string }) => {
  const navigate = useNavigate();
  const { state } = useLocation();
  const sessionId = useUnit(browserSessionModel.$tutorSessionId);
  useGate(articleModel.ArticleGate, { id });
  const article = useUnit(articleModel.$article);
  const error = useUnit(articleModel.$error);
  const readError = useUnit(newsReadModel.$readError);
  const checkFailed = useUnit(newsReadModel.$checkFailed);
  const refreshFailed = useUnit(articleModel.$refreshFailed);
  const actions = useUnit({
    retry: articleModel.retry,
    retryRead: articleModel.retryRead,
    check: newsReadModel.checkUnreadManually,
    refresh: articleModel.refreshArticleManually,
  });
  useLayoutEffect(() => window.scrollTo(0, 0), [id]);
  const back = () => {
    if (sessionId && state?.fromNewsSession === sessionId) navigate(-1);
    else navigate("/news");
  };
  if (error)
    return (
      <Styled.Wrap>
        <Button startIcon={<ArrowBackIcon />} onClick={back}>
          К новостям
        </Button>
        <Styled.Empty role="alert">
          {error === "missing" ? (
            <>
              <h2>Новость не найдена</h2>
              <p>Возможно, она была удалена или ссылка устарела.</p>
              <Button variant="outlined" onClick={back}>
                Вернуться к новостям
              </Button>
            </>
          ) : (
            <>
              <h2>Не удалось загрузить новость</h2>
              <p>Проверьте подключение и попробуйте ещё раз.</p>
              <Button variant="outlined" onClick={actions.retry}>
                Попробовать снова
              </Button>
            </>
          )}
        </Styled.Empty>
      </Styled.Wrap>
    );
  if (!article || article.id !== id) return <p role="status">Загрузка новости…</p>;
  return (
    <Styled.Page>
      <Button startIcon={<ArrowBackIcon />} onClick={back}>
        Все новости
      </Button>
      {readError === "article" ? (
        <Alert severity="error" action={<Button onClick={actions.retryRead}>Повторить</Button>}>
          Не удалось сохранить прочтение
        </Alert>
      ) : (
        checkFailed && (
          <Alert severity="warning" action={<Button onClick={actions.check}>Повторить</Button>}>
            Не удалось обновить статус прочтения
          </Alert>
        )
      )}
      {refreshFailed && (
        <Alert
          severity="warning"
          action={<Button onClick={actions.refresh}>Повторить обновление</Button>}
        >
          Не удалось обновить новость
        </Alert>
      )}
      <article>
        <Styled.Hero $hasCover={Boolean(article.cover)}>
          <Styled.HeroText>
            <Styled.DateText>{formatDateLong(article.publishedAt)}</Styled.DateText>
            <Styled.Title>{article.title}</Styled.Title>
            <Styled.Lead>{article.summary}</Styled.Lead>
            {article.videoFile && (
              <Styled.DemoLink
                href="#demonstration"
                onClick={(event) => {
                  event.preventDefault();
                  const demo = document.getElementById("demonstration");
                  demo?.focus({ preventScroll: true });
                  demo?.scrollIntoView();
                }}
              >
                <PlayCircleOutlineIcon fontSize="small" /> Смотреть демонстрацию
              </Styled.DemoLink>
            )}
          </Styled.HeroText>
          {article.cover && <NewsPicture key={article.cover.file} image={article.cover} cover />}
        </Styled.Hero>
        <NewsContent article={article} />
      </article>
    </Styled.Page>
  );
};
