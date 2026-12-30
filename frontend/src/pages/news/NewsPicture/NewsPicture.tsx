import { useState } from "react";

import { Button } from "@mui/material";

import { newsApi } from "@shared";
import type { NewsImage } from "@shared";

import * as Styled from "./NewsPicture.styled";
import { NewsImageViewer } from "../NewsImageViewer";

type NewsPictureProps = {
  image: NewsImage;
  cover?: boolean;
};

export const NewsPicture = ({ image, cover }: NewsPictureProps) => {
  const [zoom, setZoom] = useState(false);
  const [failed, setFailed] = useState(false);
  const props = {
    src: newsApi.imageUrl(image.file),
    onError: () => setFailed(true),
  };
  const trigger = {
    "aria-label": `Увеличить изображение «${image.alt}»`,
    onClick: () => setZoom(true),
  };
  if (failed)
    return (
      <div role="alert">
        <p>Не удалось загрузить изображение «{image.alt}»</p>
        <Button onClick={() => setFailed(false)}>Повторить загрузку изображения</Button>
      </div>
    );
  return (
    <>
      {cover ? (
        <Styled.CoverButton {...trigger}>
          <Styled.HeroImage {...props} alt={image.alt} />
        </Styled.CoverButton>
      ) : (
        <Styled.ImageButton {...trigger}>
          <img {...props} alt={image.alt} />
          <span>Увеличить ↗</span>
        </Styled.ImageButton>
      )}
      {zoom && <NewsImageViewer image={image} onClose={() => setZoom(false)} />}
    </>
  );
};
