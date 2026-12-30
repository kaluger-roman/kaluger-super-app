import { styled } from "@shared";

export const Figure = styled("figure")({ margin: "28px 0 36px" });

export const Caption = styled("figcaption")(({ theme }) => ({
  display: "flex",
  justifyContent: "space-between",
  gap: 12,
  alignItems: "center",
  color: "#71897a",
  fontSize: 13,
  lineHeight: 1.4,
  marginTop: 10,
  "& span:last-child": { color: "#2c8050", fontWeight: 600, minWidth: 0 },
  [theme.breakpoints.down("sm")]: { alignItems: "flex-start" },
}));
