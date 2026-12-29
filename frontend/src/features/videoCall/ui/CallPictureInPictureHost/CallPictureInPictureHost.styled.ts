import { styled } from "@shared";

export const documentStyles = {
  "html, body": { width: "100%", height: "100%", margin: 0, overflow: "hidden" },
};

export const Frame = styled("div")({
  position: "fixed",
  inset: 0,
  minWidth: 0,
  minHeight: 0,
});
