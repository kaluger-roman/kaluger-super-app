import { useGate } from "effector-react";

import { articleModel } from "@entities";
import type { NewsArticleData } from "@shared";

import * as Styled from "./NewsContent.styled";
import { NewsBlock } from "../NewsBlock";
import { NewsVideo } from "../NewsVideo";
import { newsBlocks } from "./NewsContent.helpers";

export const NewsContent = ({ article }: { article: NewsArticleData }) => {
  useGate(articleModel.ArticleShownGate, { id: article.id });
  return (
    <Styled.Content>
      {newsBlocks(article.content, article.illustrations).map((block, index) => (
        <NewsBlock key={index} block={block} />
      ))}
      {article.videoFile && (
        <NewsVideo key={article.videoFile} file={article.videoFile} title={article.title} />
      )}
    </Styled.Content>
  );
};
