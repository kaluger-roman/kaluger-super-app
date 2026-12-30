import type { NewsIllustration } from "@shared";

export type ContentBlock =
  | { kind: "heading" | "paragraph"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "image"; image: NewsIllustration };
