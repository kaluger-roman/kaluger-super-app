import type { NewsIllustration } from "@shared";

import type { ContentBlock } from "../newsContent.types";

export const newsBlocks = (content: string, illustrations: NewsIllustration[]): ContentBlock[] => {
  const blocks: ContentBlock[] = [];
  let nextImage = 0;
  content
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line, index) => {
      const heading = /^\*\*(.+?)\*\*$/.exec(line);
      if (line.startsWith("- ")) {
        const previous = blocks[blocks.length - 1];
        if (previous?.kind === "list") previous.items.push(line.slice(2));
        else blocks.push({ kind: "list", items: [line.slice(2)] });
      } else if (heading && !heading[1].includes("**")) {
        blocks.push({ kind: "heading", text: heading[1] });
      } else {
        blocks.push({ kind: "paragraph", text: line });
      }
      while (illustrations[nextImage]?.afterBlock === index + 1) {
        blocks.push({ kind: "image", image: illustrations[nextImage++] });
      }
    });
  for (const image of illustrations.slice(nextImage)) blocks.push({ kind: "image", image });
  return blocks;
};
