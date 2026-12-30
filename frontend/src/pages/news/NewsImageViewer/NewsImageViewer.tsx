import { useState } from "react";

import CloseIcon from "@mui/icons-material/Close";
import { Button, IconButton } from "@mui/material";

import { newsApi } from "@shared";
import type { NewsImage } from "@shared";

import * as Styled from "./NewsImageViewer.styled";

export const NewsImageViewer = ({ image, onClose }: { image: NewsImage; onClose: () => void }) => {
  const [failed, setFailed] = useState(false);
  return (
    <Styled.ImageDialog open onClose={onClose} maxWidth="lg" fullWidth aria-label={image.alt}>
      <Styled.DialogTop>
        <span>{image.alt}</span>
        <IconButton aria-label="Закрыть изображение" onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </Styled.DialogTop>
      <Styled.DialogHint>Перемещайте изображение, чтобы рассмотреть детали</Styled.DialogHint>
      <Styled.DialogViewport
        role="region"
        aria-label="Увеличенное изображение. Прокрутите для просмотра деталей"
        tabIndex={0}
      >
        {failed ? (
          <Button onClick={() => setFailed(false)}>Повторить загрузку изображения</Button>
        ) : (
          <Styled.DialogImage
            src={newsApi.imageUrl(image.file)}
            alt={image.alt}
            onError={() => setFailed(true)}
            onLoad={(event) => {
              const viewport = event.currentTarget.parentElement;
              if (viewport) viewport.scrollLeft = (viewport.scrollWidth - viewport.clientWidth) / 2;
            }}
          />
        )}
      </Styled.DialogViewport>
    </Styled.ImageDialog>
  );
};
