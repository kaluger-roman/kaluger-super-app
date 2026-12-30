import { styled } from "@shared";

export const VideoSection = styled("section")(({ theme }) => ({
  scrollMarginTop: 90,
  marginTop: 48,
  padding: "26px 28px 28px",
  borderRadius: 18,
  background: "#edf4ea",
  "& h2": { margin: "0 0 10px" },
  "& p": { margin: 0 },
  [theme.breakpoints.down("sm")]: { padding: "22px 18px", marginTop: 32 },
}));

export const Video = styled("video")({
  display: "block",
  width: "100%",
  borderRadius: 12,
  aspectRatio: "16 / 9",
  background: "#183d2d",
  marginTop: 20,
});
