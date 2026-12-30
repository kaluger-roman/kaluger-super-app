import * as Styled from "./NewsBlock.styled";
import type { ContentBlock } from "../newsContent.types";
import { NewsPicture } from "../NewsPicture";
import { NewsText } from "../NewsText";

export const NewsBlock = ({ block }: { block: ContentBlock }) => {
  switch (block.kind) {
    case "heading":
      return <h2>{block.text}</h2>;
    case "paragraph":
      return (
        <p>
          <NewsText text={block.text} />
        </p>
      );
    case "list":
      return (
        <ul>
          {block.items.map((text, index) => (
            <li key={index}>
              <NewsText text={text} />
            </li>
          ))}
        </ul>
      );
    case "image":
      return (
        <Styled.Figure>
          <NewsPicture key={block.image.file} image={block.image} />
          <Styled.Caption>
            <span>{block.image.caption}</span>
          </Styled.Caption>
        </Styled.Figure>
      );
  }
};
