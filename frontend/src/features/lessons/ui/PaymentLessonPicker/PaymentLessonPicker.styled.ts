import { Box, Button, FormControlLabel, Tabs, Typography } from "@mui/material";

import { styled } from "@shared";

export const Step = styled(Box)(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(2),
  minWidth: 0,
}));

export const Container = styled(Box)(({ theme }) => ({
  minWidth: 0,
  display: "grid",
  gap: theme.spacing(0.75),
}));

export const Current = styled(Box)(({ theme }) => ({
  border: `1px solid ${theme.palette.grey[200]}`,
  borderRadius: theme.shape.borderRadius,
  backgroundColor: theme.palette.grey[50],
}));

export const Navigation = styled(Tabs)(({ theme }) => ({
  minHeight: 40,
  borderBottom: `1px solid ${theme.palette.divider}`,
  "& .MuiTab-root": {
    minHeight: 40,
    minWidth: 0,
    padding: theme.spacing(0.5),
    textTransform: "none",
    whiteSpace: "nowrap",
  },
  [theme.breakpoints.down("sm")]: {
    "& .MuiTab-root": { fontSize: "0.8125rem", paddingInline: theme.spacing(0.25) },
  },
}));

export const Panel = styled(Box)(({ theme }) => ({
  minWidth: 0,
  display: "grid",
  gap: theme.spacing(0.75),
  paddingTop: theme.spacing(0.5),
}));

export const List = styled(Box)(({ theme }) => ({
  border: `1px solid ${theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius,
  maxHeight: "min(360px, 40dvh)",
  overflowY: "auto",
  overscrollBehaviorY: "contain",
  scrollbarWidth: "thin",
  [theme.breakpoints.down("sm")]: { maxHeight: "min(300px, 34dvh)" },
}));

export const Row = styled(Box)(({ theme }) => ({
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) auto",
  alignItems: "center",
  minHeight: 57,
  padding: theme.spacing(0.5, 1.5, 0.5, 1),
  gap: theme.spacing(1),
  "& + &": { borderTop: `1px solid ${theme.palette.divider}` },
  [theme.breakpoints.down("sm")]: { padding: theme.spacing(0.5, 1, 0.5, 0.5) },
}));

export const Choice = styled(FormControlLabel)({
  margin: 0,
  "& .MuiFormControlLabel-label": { minWidth: 0 },
});
export const Position = styled(Typography)({ display: "block", fontWeight: 600 });
export const LessonName = styled(Typography)({ fontWeight: 600 });
export const Price = styled(Typography)({ fontWeight: 700, whiteSpace: "nowrap" });

export const Empty = styled(Typography)(({ theme }) => ({
  padding: theme.spacing(1, 0.5),
}));

export const Pagination = styled(Box)(({ theme }) => ({
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  minHeight: 36,
  gap: theme.spacing(1),
}));

export const ShowMore = styled(Button)(({ theme }) => ({
  padding: theme.spacing(0.5, 1.25),
}));
