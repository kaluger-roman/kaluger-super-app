import { styled } from "@shared";

export const Content = styled("div")(({ theme }) => ({
  maxWidth: 720,
  margin: "48px auto 0",
  color: "#355542",
  fontSize: 17,
  lineHeight: 1.75,
  "& h2": {
    color: "#204331",
    fontSize: 26,
    lineHeight: 1.25,
    letterSpacing: "-.02em",
    margin: "40px 0 14px",
  },
  "& p": { margin: "0 0 20px" },
  "& li": { marginBottom: 8 },
  [theme.breakpoints.down("sm")]: {
    marginTop: 30,
    fontSize: 16,
    "& h2": { fontSize: 23, marginTop: 32 },
  },
}));
