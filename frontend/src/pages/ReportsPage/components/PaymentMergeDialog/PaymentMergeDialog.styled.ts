import { Box, Typography } from "@mui/material";

import { styled } from "@shared";

export const Source = styled(Box)(({ theme }) => ({
  padding: theme.spacing(0.75, 1.5),
  borderRadius: theme.shape.borderRadius,
  backgroundColor: theme.palette.grey[50],
  border: `1px solid ${theme.palette.grey[100]}`,
  [theme.breakpoints.down("sm")]: { padding: theme.spacing(0.75, 1) },
}));

export const SourceRow = styled(Box)(({ theme }) => ({
  display: "flex",
  justifyContent: "space-between",
  alignItems: "baseline",
  gap: theme.spacing(0.75),
  padding: theme.spacing(0.4, 0),
  "& + &": { borderTop: `1px solid ${theme.palette.divider}` },
}));

export const Amount = styled(Typography)({ fontWeight: 700, whiteSpace: "nowrap" });
