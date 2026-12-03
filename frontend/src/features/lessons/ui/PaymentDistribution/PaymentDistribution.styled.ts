import { Box, DialogActions, DialogContent, Typography } from "@mui/material";

import { styled } from "@shared";

export const Body = styled(DialogContent)(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(2),
  minWidth: 0,
  paddingBottom: theme.spacing(2.5),
  [theme.breakpoints.down("sm")]: {
    paddingBottom: theme.spacing(2),
  },
}));

export const Actions = styled(DialogActions)(({ theme }) => ({
  flexWrap: "wrap",
  justifyContent: "space-between",
  gap: theme.spacing(1),
  borderTop: `1px solid ${theme.palette.divider}`,
  padding: theme.spacing(1.5, 3),
  "& > :not(:first-of-type)": { marginLeft: 0 },
  "& .MuiButton-contained.Mui-disabled": {
    background: theme.palette.action.disabledBackground,
    color: theme.palette.action.disabled,
  },
  [theme.breakpoints.down("sm")]: {
    padding: theme.spacing(1.5, 2.5),
  },
}));

export const FieldPair = styled(Box)(({ theme }) => ({
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: theme.spacing(1.5),
  minWidth: 0,
  paddingTop: theme.spacing(0.75),
  "& .MuiInputBase-input": { minWidth: 0, fontVariantNumeric: "tabular-nums" },
  [theme.breakpoints.down("sm")]: {
    gap: theme.spacing(1),
    "& .MuiInputBase-input": { paddingInline: theme.spacing(1.25) },
    "& .MuiPickersInputBase-root": { paddingRight: theme.spacing(1) },
    "& .MuiPickersInputBase-sectionsContainer": { fontSize: "0.875rem", minWidth: 0 },
  },
}));

export const AllocationList = styled("ul")(({ theme }) => ({
  listStyle: "none",
  padding: 0,
  margin: 0,
  border: `1px solid ${theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius,
  overflow: "hidden",
}));

export const AllocationRow = styled("li")(({ theme }) => ({
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) minmax(98px, 124px) auto",
  alignItems: "center",
  gap: theme.spacing(1),
  padding: theme.spacing(1.5),
  "& + &": { borderTop: `1px solid ${theme.palette.divider}` },
  [theme.breakpoints.down("sm")]: {
    gridTemplateColumns: "minmax(0, 1fr) minmax(94px, 104px) auto",
    padding: theme.spacing(1.25, 1),
    gap: theme.spacing(0.75),
    "& .MuiIconButton-root": { padding: theme.spacing(0.75) },
  },
}));

export const AllocationHeading = styled(Typography)(({ theme }) => ({
  fontWeight: 700,
  marginBottom: theme.spacing(0.75),
}));

export const LessonTitle = styled(Typography)({ fontWeight: 600 });
export const AllocationBalance = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "baseline",
  justifyContent: "space-between",
  gap: theme.spacing(1),
  fontVariantNumeric: "tabular-nums",
}));

export const AllocationAmount = styled(Typography)({ fontWeight: 700, whiteSpace: "nowrap" });
