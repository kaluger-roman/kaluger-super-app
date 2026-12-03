import { Box, Typography } from "@mui/material";

import { styled } from "@shared";

export const Total = styled(Box)(({ theme }) => ({
  borderRadius: theme.shape.borderRadius,
  background: "#e0f2f1",
  padding: theme.spacing(1, 1.5),
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: theme.spacing(1),
}));

export const Amount = styled(Typography)({
  color: "#00695c",
  fontWeight: 700,
  whiteSpace: "nowrap",
});

export const Lessons = styled("ul")(({ theme }) => ({
  listStyle: "none",
  margin: 0,
  padding: 0,
  overflow: "hidden",
  borderRadius: theme.shape.borderRadius,
  border: `1px solid ${theme.palette.divider}`,
}));

export const Lesson = styled("li")(({ theme }) => ({
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) auto",
  gap: theme.spacing(1),
  padding: theme.spacing(1, 1.25),
  "& + &": { borderTop: `1px solid ${theme.palette.divider}` },
}));
