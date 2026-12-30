import { styled } from "@shared";

export const Wrap = styled("div")(({ theme }) => ({
  maxWidth: 1120,
  margin: "0 auto",
  padding: "26px 32px 80px",
  [theme.breakpoints.down("sm")]: { padding: "16px 16px 70px" },
}));
export const Header = styled("header")(({ theme }) => ({
  display: "flex",
  alignItems: "end",
  justifyContent: "space-between",
  gap: 20,
  marginBottom: 12,
  "& button": { whiteSpace: "nowrap", textTransform: "none" },
  [theme.breakpoints.down("sm")]: {
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
    "& button": {
      fontSize: 12,
      whiteSpace: "normal",
      lineHeight: 1.2,
      textAlign: "right",
      padding: 4,
      maxWidth: 150,
    },
  },
}));
export const Title = styled("h1")(({ theme }) => ({
  margin: "8px 0",
  fontSize: 36,
  letterSpacing: "-.035em",
  lineHeight: 1.1,
  color: "#183d2d",
  [theme.breakpoints.down("sm")]: { fontSize: 30 },
}));
export const SectionLine = styled("div")({
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  marginBottom: 16,
  gap: 12,
  "& h2": { margin: 0, fontSize: 20, letterSpacing: "-.02em" },
  "& span": { color: "#70907b", fontSize: 13, whiteSpace: "nowrap" },
});
export const Grid = styled("div")(({ theme }) => ({
  display: "grid",
  gridTemplateColumns: "repeat(6, minmax(0, 1fr))",
  gap: 16,
  [theme.breakpoints.down("md")]: { gridTemplateColumns: "repeat(6, minmax(0, 1fr))" },
  [theme.breakpoints.down("sm")]: { gridTemplateColumns: "minmax(0, 1fr)" },
}));
export const PaginationRow = styled("div")(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 16,
  marginTop: 36,
  color: "#779080",
  fontSize: 13,
  [theme.breakpoints.down("sm")]: { flexDirection: "column", "& ul": { justifyContent: "center" } },
}));
export const Empty = styled("div")({
  textAlign: "center",
  background: "white",
  border: "1px solid #e1ece3",
  borderRadius: 18,
  padding: "70px 20px",
  "& h2": { margin: "16px 0 8px", fontSize: 22 },
  "& p": { color: "#71897a", margin: "0 0 22px" },
});
export const EmptyIcon = styled("div")({
  display: "inline-grid",
  placeItems: "center",
  background: "#e9f5eb",
  color: "#4a9161",
  width: 56,
  height: 56,
  borderRadius: 18,
  fontSize: 28,
});
