import { Link } from "react-router-dom";

import { styled } from "@shared";

export const Card = styled(Link)<{ $featured: boolean; $illustrated: boolean }>(
  ({ theme, $featured, $illustrated }) => ({
    gridColumn: $illustrated ? "span 3" : "span 2",
    minWidth: 0,
    textDecoration: "none",
    overflowWrap: "anywhere",
    font: "inherit",
    textAlign: "left",
    color: "inherit",
    padding: 0,
    overflow: "hidden",
    border: "1px solid #dfece1",
    borderRadius: 16,
    background: "#fff",
    cursor: "pointer",
    display: "flex",
    flexDirection: $illustrated ? "row" : "column",
    [theme.breakpoints.between("sm", "md")]: {
      ...($illustrated && { flexDirection: "column", "& > div:first-of-type": { width: "100%" } }),
    },
    transition: "box-shadow .2s, transform .2s",
    "&:hover": { boxShadow: "0 12px 32px #244b2c18", transform: "translateY(-2px)" },
    "&:focus-visible": { outline: "3px solid #73b989", outlineOffset: 3 },
    ...($featured && {
      gridColumn: "1 / -1",
      flexDirection: "row",
      background: "#183d2e",
      borderColor: "#183d2e",
      "& h2": { color: "#fff", fontSize: 34, lineHeight: 1.13, maxWidth: 460 },
      "& p": { color: "#d2e3d6", fontSize: 15 },
      "& [data-meta]": { color: "#c2d7c6" },
      "& [data-new]": { color: "#afe3bb" },
      "& [data-more]": { color: "#c8ebce" },
    }),
    [theme.breakpoints.down("sm")]: {
      gridColumn: "auto",
      flexDirection: "column",
      ...($featured && { "& h2": { fontSize: 25 }, "& p": { fontSize: 14 } }),
    },
  })
);
export const CardImage = styled("div")<{ $featured: boolean }>(({ theme, $featured }) => ({
  position: "relative",
  flexShrink: 0,
  width: $featured ? "48%" : "40%",
  minHeight: $featured ? 300 : 220,
  overflow: "hidden",
  background: "#d8ebdc",
  "& img": {
    width: "100%",
    height: "100%",
    position: "absolute",
    objectFit: "cover",
    objectPosition: "center",
  },
  [theme.breakpoints.down("sm")]: { width: "100%", minHeight: $featured ? 170 : 145 },
}));
export const ImageLabel = styled("span")({
  position: "absolute",
  left: 16,
  bottom: 16,
  display: "flex",
  alignItems: "center",
  gap: 5,
  color: "white",
  background: "#163e2de0",
  borderRadius: 20,
  padding: "6px 11px",
  fontSize: 12,
  fontWeight: 600,
});
export const CardContent = styled("div")({
  display: "flex",
  flexDirection: "column",
  minWidth: 0,
  flex: 1,
  padding: "22px 24px",
});
export const Meta = styled("div")({
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: 12,
  color: "#799183",
  fontSize: 12,
  fontWeight: 500,
});
export const New = styled("span")({ color: "#2e8b52", fontSize: 11, fontWeight: 700 });
export const CardTitle = styled("h2")({
  color: "#204331",
  fontSize: 19,
  lineHeight: 1.3,
  margin: "14px 0 9px",
  letterSpacing: "-.02em",
});
export const CardText = styled("p")({
  color: "#668073",
  fontSize: 14,
  lineHeight: 1.55,
  margin: "0 0 22px",
});
export const More = styled("span")({
  color: "#328052",
  fontSize: 13,
  fontWeight: 700,
  display: "flex",
  alignItems: "center",
  gap: 6,
  marginTop: "auto",
});
