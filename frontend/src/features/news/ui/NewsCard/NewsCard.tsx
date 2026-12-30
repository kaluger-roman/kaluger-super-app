import { useState } from "react";

import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import PlayCircleOutlineIcon from "@mui/icons-material/PlayCircleOutline";
import { useUnit } from "effector-react";
import { useLocation } from "react-router-dom";

import type { NewsItem } from "@shared";
import { browserSessionModel, formatDateLong, newsApi } from "@shared";

import * as Styled from "./NewsCard.styled";

type NewsCardProps = {
  news: NewsItem;
  featured: boolean;
};

export const NewsCard = ({ news, featured }: NewsCardProps) => {
  const [failedFile, setFailedFile] = useState<string>();
  const { key } = useLocation();
  const sessionId = useUnit(browserSessionModel.$tutorSessionId);
  const cover = news.cover?.file !== failedFile ? news.cover : null;
  return (
    <Styled.Card
      id={`article-${news.id}`}
      to={`/news/${encodeURIComponent(news.id)}`}
      state={{ fromNewsSession: sessionId }}
      onClick={(event) => {
        if (
          event.button === 0 &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          !event.shiftKey &&
          sessionId
        ) {
          sessionStorage.setItem(`news-card:${sessionId}:${key}`, news.id);
        }
      }}
      $featured={featured}
      $illustrated={!featured && !!cover}
    >
      {cover && (
        <Styled.CardImage $featured={featured}>
          <img
            src={newsApi.imageUrl(cover.file)}
            alt={cover.alt}
            onError={() => setFailedFile(cover.file)}
          />
          {news.videoFile && (
            <Styled.ImageLabel>
              <PlayCircleOutlineIcon fontSize="small" /> Видео
            </Styled.ImageLabel>
          )}
        </Styled.CardImage>
      )}
      <Styled.CardContent>
        <Styled.Meta data-meta>
          <time dateTime={news.publishedAt}>{formatDateLong(news.publishedAt)}</time>
          {news.unread && <Styled.New data-new>● Новое</Styled.New>}
          {!cover && news.videoFile && <span>Видео</span>}
        </Styled.Meta>
        <Styled.CardTitle>{news.title}</Styled.CardTitle>
        <Styled.CardText>{news.summary}</Styled.CardText>
        <Styled.More data-more>
          Читать новость <ArrowForwardIcon fontSize="small" />
        </Styled.More>
      </Styled.CardContent>
    </Styled.Card>
  );
};
