import { Box, Button, Card } from "@mui/material";

import { styled } from "@shared";

export const Section = styled(Card)(({ theme }) => ({
  padding: theme.spacing(3),
  [theme.breakpoints.down("sm")]: {
    padding: theme.spacing(2, 1.5),
  },
}));

export const Header = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  justifyContent: "space-between",
  gap: theme.spacing(1),
  marginBottom: theme.spacing(2),
}));

export const HeaderActions = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: theme.spacing(0.75),
  "& .MuiButton-root": {
    minHeight: 32,
    padding: theme.spacing(0.375, 0.75),
    borderRadius: theme.spacing(1),
    fontSize: "0.8125rem",
    whiteSpace: "nowrap",
  },
  "& .MuiButton-startIcon": {
    marginInlineStart: 0,
    marginInlineEnd: theme.spacing(0.5),
    "& .MuiSvgIcon-root": { fontSize: 16 },
  },
  [theme.breakpoints.down("sm")]: {
    "& .MuiButton-root": { fontSize: "0.75rem" },
  },
}));

export const MergeAction = styled(Button)(({ theme }) => ({
  [theme.breakpoints.down("sm")]: {
    "& .MuiButton-startIcon": { display: "none" },
  },
}));

export const SelectionBar = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: theme.spacing(1),
  flexWrap: "wrap",
  padding: theme.spacing(1.25, 1.5),
  marginBottom: theme.spacing(1.5),
  borderRadius: theme.shape.borderRadius,
  backgroundColor: theme.palette.grey[50],
  border: `1px solid ${theme.palette.grey[200]}`,
  [theme.breakpoints.down("sm")]: { padding: theme.spacing(1) },
}));

export const SelectionActions = styled(Box)(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  gap: theme.spacing(0.5),
  marginLeft: "auto",
}));

export const DayList = styled(Box)(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(2.5),
  marginTop: theme.spacing(3),
}));
