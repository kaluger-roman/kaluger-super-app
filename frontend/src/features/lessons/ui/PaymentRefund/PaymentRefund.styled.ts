import { Box, Button, Dialog, Typography } from "@mui/material";
import type { Theme } from "@mui/material/styles";

import { styled } from "@shared";

export const Window = styled(Dialog)(({ theme }) => ({
  "& .MuiDialog-paper": {
    width: "min(520px, calc(100% - 24px))",
    margin: theme.spacing(1.5),
    maxHeight: "calc(100% - 24px)",
  },
  "& .MuiDialogTitle-root": { fontSize: "1.25rem", paddingBottom: theme.spacing(1.5) },
  "& .MuiDialogContent-root": { paddingTop: 0 },
  "& .MuiDialogActions-root": { paddingInline: theme.spacing(2) },
  "& .MuiTypography-body2": { fontSize: "0.875rem", lineHeight: 1.45 },
  [theme.breakpoints.down("sm")]: {
    "& .MuiDialogTitle-root, & .MuiDialogContent-root": { paddingInline: theme.spacing(2) },
    "& .MuiDialogActions-root": { paddingInline: theme.spacing(1.5) },
  },
}));

const dialogButtonStyles = (theme: Theme) => ({
  padding: theme.spacing(1, 1.75),
  minHeight: 42,
  borderRadius: 10,
  [theme.breakpoints.down("sm")]: { paddingInline: theme.spacing(1.25) },
});

export const DialogButton = styled(Button)(({ theme }) => dialogButtonStyles(theme));

export const LessonBalance = styled(Box)(({ theme }) => ({
  marginBlock: theme.spacing(0.75, 1),
  borderLeft: "3px solid #deb261",
  padding: theme.spacing(0.5, 1.25),
  background: "#fffbf2",
  borderRadius: 6,
  fontVariantNumeric: "tabular-nums",
  "& strong": { whiteSpace: "nowrap" },
}));

export const Panel = styled(Box)(({ theme }) => ({
  padding: theme.spacing(1.5, 1.75),
  background: "#f2f7f4",
  borderRadius: 12,
  display: "grid",
  gap: theme.spacing(0.75),
  fontVariantNumeric: "tabular-nums",
}));

export const Row = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "baseline",
  justifyContent: "space-between",
  gap: theme.spacing(1),
  fontSize: "0.875rem",
  "& > :last-child": { whiteSpace: "nowrap" },
}));

export const Label = styled(Typography)({ color: "#51665c" });

export const Negative = styled("strong")({ color: "#983e36", whiteSpace: "nowrap" });

export const Action = styled(Button)(({ theme }) => ({
  minHeight: 38,
  padding: theme.spacing(0.5, 1.25),
  fontSize: "0.875rem",
  borderRadius: 10,
  whiteSpace: "nowrap",
  "& .MuiButton-startIcon": { marginRight: theme.spacing(0.75), marginLeft: 0 },
  "& .MuiButton-startIcon > svg": { fontSize: 18 },
  "&:focus-visible": { outline: "2px solid currentColor", outlineOffset: 2 },
  [theme.breakpoints.down("sm")]: { minHeight: 42 },
}));

export const DialogAction = styled(Action)(({ theme }) => dialogButtonStyles(theme));
