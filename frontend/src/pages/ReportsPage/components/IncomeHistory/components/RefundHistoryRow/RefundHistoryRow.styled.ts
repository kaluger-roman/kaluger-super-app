import { Box, ListItemButton, Typography } from "@mui/material";

import { styled } from "@shared";

export const Row = styled(ListItemButton)(({ theme }) => ({
  display: "grid",
  gridTemplateColumns: "auto minmax(0, 1fr) auto",
  gap: theme.spacing(1.25),
  padding: theme.spacing(1.5, 2),
  borderRadius: 10,
  [theme.breakpoints.down("sm")]: {
    gridTemplateColumns: "auto minmax(0, 1fr)",
    padding: theme.spacing(1.5, 1),
    gap: theme.spacing(0.75),
  },
}));

export const Icon = styled(Box)({
  width: 34,
  height: 34,
  borderRadius: "50%",
  display: "grid",
  placeItems: "center",
  color: "#983e36",
  background: "#fbeeea",
});

export const Value = styled(Typography)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  gap: theme.spacing(0.25),
  color: "#983e36",
  fontWeight: 700,
  whiteSpace: "nowrap",
  [theme.breakpoints.down("sm")]: {
    gridColumn: 2,
    justifyContent: "space-between",
  },
}));

export const Name = styled(Typography)({ overflowWrap: "anywhere" });
