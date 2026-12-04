import { Box, Dialog, FormControlLabel, Typography } from "@mui/material";

import { styled } from "@shared";

export const RuleDialog = styled(Dialog)(({ theme }) => ({
  "& .MuiDialog-paper": { maxHeight: "calc(100dvh - 64px)" },
  [theme.breakpoints.down("sm")]: {
    "& .MuiDialog-paper": {
      margin: theme.spacing(1.5),
      width: `calc(100% - ${theme.spacing(3)})`,
      maxHeight: `calc(100dvh - ${theme.spacing(3)})`,
    },
    "& .MuiDialogTitle-root, & .MuiDialogContent-root": { paddingInline: theme.spacing(2) },
  },
}));

export const Setting = styled(FormControlLabel)({
  margin: 0,
  "& .MuiFormControlLabel-label": { fontSize: "0.875rem" },
});

export const Scopes = styled(Box)(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  gap: theme.spacing(0.25, 1),
  marginTop: theme.spacing(-1),
  "& .MuiCheckbox-root": { padding: theme.spacing(0.75) },
  [theme.breakpoints.down("sm")]: { flexDirection: "column" },
}));

export const Summary = styled(Box)(({ theme }) => ({
  flex: "0 0 auto",
  display: "grid",
  gridTemplateColumns: "0.75fr 1fr 1.35fr",
  padding: theme.spacing(1.25, 3),
  gap: theme.spacing(1),
  backgroundColor: theme.palette.grey[50],
  borderTop: `1px solid ${theme.palette.divider}`,
  [theme.breakpoints.down("sm")]: {
    padding: theme.spacing(1, 2),
    gap: theme.spacing(0.5),
  },
}));

export const MetricLabel = styled(Typography)({
  display: "block",
  lineHeight: 1.25,
  minWidth: 0,
});

export const MetricValue = styled(Typography)({
  fontWeight: 700,
  fontVariantNumeric: "tabular-nums",
});
