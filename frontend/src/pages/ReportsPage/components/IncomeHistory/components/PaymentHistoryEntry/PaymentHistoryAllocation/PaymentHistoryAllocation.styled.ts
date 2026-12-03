import { Box, ButtonBase, Typography } from "@mui/material";

import { styled } from "@shared";

export const Allocation = styled(Box)(({ theme }) => ({
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) auto",
  alignItems: "start",
  gap: theme.spacing(0.75),
  padding: theme.spacing(0.75, 0.5),
  "& + &": { borderTop: `1px solid ${theme.palette.divider}` },
}));

export const LessonButton = styled(ButtonBase)(({ theme }) => ({
  display: "inline-flex",
  textAlign: "left",
  overflowWrap: "anywhere",
  borderRadius: theme.shape.borderRadius,
  fontWeight: 600,
  fontSize: theme.typography.body2.fontSize,
  "&:hover": { color: theme.palette.primary.main },
  "&.Mui-focusVisible": { outline: `2px solid ${theme.palette.primary.main}` },
}));

export const LessonName = styled(Typography)({ fontWeight: 600, overflowWrap: "anywhere" });
export const Amount = styled(Typography)({ fontWeight: 700, whiteSpace: "nowrap" });

export const Value = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-end",
  gap: theme.spacing(0.5),
}));

export const Meta = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: theme.spacing(0.5),
  "&:not(:empty)": { marginTop: theme.spacing(0.5) },
}));
