import { styled } from "@shared";

export const Page = styled("div")(({ theme }) => ({
  maxWidth: 1120,
  overflowWrap: "anywhere",
  margin: "0 auto",
  padding: "26px 32px 80px",
  [theme.breakpoints.down("sm")]: { padding: "16px 16px 60px" },
}));

export const Hero = styled("header")<{ $hasCover: boolean }>(({ theme, $hasCover }) => ({
  display: "grid",
  gridTemplateColumns: $hasCover ? "1.05fr .95fr" : "1fr",
  overflow: "hidden",
  marginTop: 18,
  borderRadius: 20,
  background: "#edf4ea",
  [theme.breakpoints.down("sm")]: {
    display: "flex",
    flexDirection: "column",
    marginTop: 12,
    borderRadius: 16,
  },
}));

export const HeroText = styled("div")(({ theme }) => ({
  padding: "38px 40px 40px",
  alignSelf: "center",
  [theme.breakpoints.down("sm")]: { padding: "24px 22px 22px" },
}));

export const DateText = styled("div")({ color: "#528061", fontSize: 13, fontWeight: 600 });

export const Title = styled("h1")(({ theme }) => ({
  margin: "15px 0 16px",
  color: "#183d2d",
  fontSize: 42,
  lineHeight: 1.1,
  letterSpacing: "-.035em",
  [theme.breakpoints.down("sm")]: { fontSize: 29, lineHeight: 1.14, margin: "10px 0 12px" },
}));

export const Lead = styled("p")(({ theme }) => ({
  color: "#526e5c",
  fontSize: 17,
  lineHeight: 1.55,
  margin: "0 0 22px",
  [theme.breakpoints.down("sm")]: { fontSize: 15, marginBottom: 16 },
}));

export const DemoLink = styled("a")({
  display: "inline-flex",
  alignItems: "center",
  gap: 8,
  color: "#287b49",
  fontWeight: 700,
  fontSize: 14,
  textDecoration: "none",
  "&:hover": { textDecoration: "underline" },
  "&:focus-visible": { outline: "3px solid #73b989", outlineOffset: 4 },
});

export const Wrap = styled("div")(({ theme }) => ({
  maxWidth: 1120,
  margin: "0 auto",
  padding: "26px 32px 80px",
  [theme.breakpoints.down("sm")]: { padding: "16px 16px 70px" },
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
