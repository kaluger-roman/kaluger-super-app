import { useState } from "react";

import { Button } from "@mui/material";

import { newsApi } from "@shared";

import * as Styled from "./NewsVideo.styled";

export const NewsVideo = ({ file, title }: { file: string; title: string }) => {
  const [failed, setFailed] = useState(false);
  return (
    <Styled.VideoSection id="demonstration" tabIndex={-1}>
      <h2>Посмотрите, как это работает</h2>
      {failed ? (
        <div role="alert">
          <p>Не удалось загрузить видео</p>
          <Button onClick={() => setFailed(false)}>Повторить загрузку видео</Button>
        </div>
      ) : (
        <Styled.Video
          src={newsApi.videoUrl(file)}
          controls
          playsInline
          preload="none"
          crossOrigin="anonymous"
          aria-label={`Видео: ${title}`}
          onError={() => setFailed(true)}
        />
      )}
    </Styled.VideoSection>
  );
};
