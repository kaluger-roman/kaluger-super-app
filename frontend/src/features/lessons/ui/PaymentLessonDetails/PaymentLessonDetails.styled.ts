import { Box, Typography } from "@mui/material";

import { styled } from "@shared";

export const Payment = styled(Box)(({ theme }) => ({
  border: `1px solid ${theme.palette.grey[200]}`,
  borderRadius: theme.shape.borderRadius,
  background: theme.palette.grey[50],
  padding: theme.spacing(1.5),
  display: "grid",
  gap: theme.spacing(0.75),
}));

export const AmountRow = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "baseline",
  justifyContent: "space-between",
  gap: theme.spacing(1),
}));

export const Value = styled(Typography)({ fontWeight: 700, whiteSpace: "nowrap" });

export const Allocations = styled("ul")(({ theme }) => ({
  display: "grid",
  gap: theme.spacing(0.75),
  margin: 0,
  padding: 0,
  listStyle: "none",
}));

export const Allocation = styled("li")(({ theme }) => ({
  display: "grid",
  gap: theme.spacing(0.5),
  padding: theme.spacing(1),
  border: `1px solid ${theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius,
  background: theme.palette.background.paper,
}));
