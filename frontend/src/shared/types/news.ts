export type NewsImage = {
  file: string;
  alt: string;
};

export type NewsIllustration = NewsImage & {
  caption: string;
  afterBlock?: number | null;
};

export type NewsItem = {
  id: string;
  title: string;
  content: string;
  summary: string;
  cover?: NewsImage;
  unread: boolean;
  version: string | null;
  videoFile?: string | null;
  publishedAt: string;
  createdAt: string;
};

export type NewsPagination = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export type NewsListResponse = {
  news: NewsItem[];
  unreadCount: number;
  pagination: NewsPagination;
};

export type NewsArticleData = NewsItem & {
  illustrations: NewsIllustration[];
};
