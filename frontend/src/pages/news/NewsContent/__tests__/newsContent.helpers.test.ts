import { describe, expect, it } from "vitest";

import type { NewsIllustration } from "@shared";

import { newsBlocks } from "../NewsContent.helpers";

const image = (name: string, afterBlock?: number): NewsIllustration => ({
  file: `${name}.png`,
  alt: name,
  caption: `Подпись ${name}`,
  afterBlock,
});

describe("newsBlocks", () => {
  it("uses nonempty text-line positions, keeps illustration order, and splits lists at an illustration", () => {
    const first = image("one", 3);
    const second = image("two", 3);
    const final = image("gallery");
    expect(
      newsBlocks("**Раздел**\n\nТекст\n- Один\n\n- Два\n- Три\n", [first, second, final])
    ).toEqual([
      { kind: "heading", text: "Раздел" },
      { kind: "paragraph", text: "Текст" },
      { kind: "list", items: ["Один"] },
      { kind: "image", image: first },
      { kind: "image", image: second },
      { kind: "list", items: ["Два", "Три"] },
      { kind: "image", image: final },
    ]);
  });

  it("keeps an empty text empty and preserves remaining illustrations in the final gallery", () => {
    const gallery = image("gallery");
    expect(newsBlocks("\r\n  \n", [])).toEqual([]);
    expect(newsBlocks("\n", [gallery])).toEqual([{ kind: "image", image: gallery }]);
  });
});
