import { useParams } from "react-router-dom";

import { NewsList } from "@features/news";

import { NewsArticle } from "./NewsArticle";

export const NewsPage = () => {
  const { id } = useParams();
  return id ? <NewsArticle key={id} id={id} /> : <NewsList />;
};
