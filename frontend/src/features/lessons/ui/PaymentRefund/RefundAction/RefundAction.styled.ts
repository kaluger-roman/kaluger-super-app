import { Box, ButtonBase } from "@mui/material";

import { styled } from "@shared";

export const Bar = styled(Box)<{ $location: "history" | "receipt" }>(({ theme, $location }) => ({
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  justifyContent: "space-between",
  columnGap: theme.spacing(1),
  rowGap: theme.spacing(0.75),
  paddingInline: $location === "history" ? theme.spacing(2) : 0,
  paddingBottom: $location === "history" ? theme.spacing(1) : 0,
  [theme.breakpoints.down("sm")]: {
    paddingInline: $location === "history" ? theme.spacing(1) : 0,
  },
}));

export const Entry = styled(ButtonBase)(({ theme }) => ({
  textAlign: "left",
  display: "inline-flex",
  gap: theme.spacing(0.25),
  fontSize: "0.875rem",
  justifyContent: "flex-start",
  color: theme.palette.primary.dark,
  minHeight: 36,
  borderRadius: 6,
  "&:hover": { textDecoration: "underline" },
  "&:focus-visible": { outline: "2px solid currentColor" },
}));
