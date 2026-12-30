export type NewsImageData = { file: string; alt: string };
export type NewsIllustration = NewsImageData & { caption: string; afterBlock?: number | null };
export type NewsDraft = {
  version: string;
  articleId?: string;
  releaseDate: string;
  title: string;
  summary: string;
  content: string;
  cover?: NewsImageData;
  illustrations?: NewsIllustration[];
  videoFile?: string;
  push: { title: string; body: string };
};
export type NewsDecision = "send" | "skip";
export type NewsApproval = { decision: NewsDecision; digest: string; approvedAt: string };
export type NewsMaterial = {
  format: 1;
  draft: NewsDraft;
  url: string;
  hashes: Record<string, string>;
};
export type NewsPackage = NewsMaterial & { approval: NewsApproval | null };
export type NewsArticleResponse = NewsItemResponse & { illustrations: NewsIllustration[] };
export type NewsItemResponse = {
  summary: string;
  cover?: NewsImageData;
  unread: boolean;
  id: string;
  title: string;
  content: string;
  version: string | null;
  videoFile?: string | null;
  publishedAt: string;
  createdAt: string;
};

export type NewsPaginationResponse = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};
