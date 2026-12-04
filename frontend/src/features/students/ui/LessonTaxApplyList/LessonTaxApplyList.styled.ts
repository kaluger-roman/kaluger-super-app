import { Box, Typography } from "@mui/material";

import { styled } from "@shared";

export const Group = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: theme.spacing(1),
  paddingInline: theme.spacing(0.5, 1),
  minWidth: 0,
}));

export const RowDetails = styled("span")(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(0.2),
  paddingBlock: theme.spacing(0.25),
  lineHeight: 1.3,
}));

export const RowReason = styled(Typography)(({ theme }) => ({
  color: theme.palette.text.secondary,
  lineHeight: 1.35,
}));

export const ModeChange = styled(Typography)({ fontWeight: 600, lineHeight: 1.4 });
