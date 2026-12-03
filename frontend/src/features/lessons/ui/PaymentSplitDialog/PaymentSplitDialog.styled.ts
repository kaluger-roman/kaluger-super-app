import { Box, Typography } from "@mui/material";

import { styled } from "@shared";

export const Lesson = styled(Box)(({ theme }) => ({
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) minmax(124px, 158px)",
  alignItems: "center",
  gap: theme.spacing(1.25),
  padding: theme.spacing(1.5, 1.25),
  border: `1px solid ${theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius,
  "& .MuiInputBase-input": { minWidth: 0 },
  [theme.breakpoints.down("sm")]: {
    padding: theme.spacing(1.25, 0.75),
    gridTemplateColumns: "minmax(0, 1fr) minmax(132px, 146px)",
    "& .MuiInputBase-input": { paddingInline: theme.spacing(0.75) },
    "& .MuiPickersInputBase-root": { paddingRight: theme.spacing(1) },
    "& .MuiPickersInputBase-sectionsContainer": { fontSize: "0.875rem", minWidth: 0 },
  },
}));
export const Amount = styled(Typography)({ fontWeight: 700, fontVariantNumeric: "tabular-nums" });
