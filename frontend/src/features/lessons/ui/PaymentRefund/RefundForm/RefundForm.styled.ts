import { Box, Button } from "@mui/material";

import { styled } from "@shared";

export const Fields = styled(Box)(({ theme }) => ({
  display: "grid",
  gridTemplateColumns: "1fr 1fr",
  paddingTop: theme.spacing(0.5),
  gap: theme.spacing(1.5),
  [theme.breakpoints.down("sm")]: {
    gridTemplateColumns: "1fr",
    gap: theme.spacing(2),
  },
}));

export const Allocation = styled(Box)(({ theme }) => ({
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) 110px",
  alignItems: "center",
  gap: theme.spacing(1),
  paddingBlock: theme.spacing(1.25),
  borderBottom: `1px solid ${theme.palette.divider}`,
  "& .MuiInputBase-input": { fontVariantNumeric: "tabular-nums" },
  "& .MuiTypography-caption": { display: "block", lineHeight: 1.5 },
}));

export const AllocationHeader = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  flexWrap: "wrap",
  columnGap: theme.spacing(0.5),
}));

export const FillBalanceButton = styled(Button)(({ theme }) => ({
  padding: theme.spacing(0.5, 0.75),
  fontSize: ".8125rem",
  minHeight: 32,
  borderRadius: 10,
}));
