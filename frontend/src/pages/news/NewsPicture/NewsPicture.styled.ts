import { styled } from "@shared";

export const HeroImage = styled("img")(({ theme }) => ({
  display: "block",
  width: "100%",
  minWidth: 0,
  height: "100%",
  maxHeight: 520,
  minHeight: 360,
  objectFit: "cover",
  [theme.breakpoints.down("sm")]: { height: 170, minHeight: 0 },
}));

export const ImageButton = styled("button")({
  position: "relative",
  display: "block",
  width: "100%",
  padding: 8,
  border: "1px solid #dfe9df",
  borderRadius: 16,
  overflow: "hidden",
  cursor: "zoom-in",
  background: "#f2f7f1",
  "& img": { display: "block", width: "100%", borderRadius: 10 },
  "& span": {
    position: "absolute",
    right: 20,
    bottom: 20,
    color: "#183d2d",
    background: "#fff",
    borderRadius: 20,
    padding: "6px 12px",
    fontSize: 13,
    fontWeight: 700,
  },
  "&:focus-visible": { outline: "3px solid #73b989", outlineOffset: 3 },
});

export const CoverButton = styled("button")({
  display: "block",
  minWidth: 0,
  width: "100%",
  border: 0,
  padding: 0,
  background: "transparent",
  cursor: "zoom-in",
  "&:focus-visible": { outline: "3px solid #73b989", outlineOffset: -4 },
});
