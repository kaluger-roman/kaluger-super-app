import { Box, Button, ButtonBase, ListItem, Typography } from "@mui/material";

import { styled } from "@shared";

export const Container = styled(ListItem)({ display: "block" });

export const Header = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  minWidth: 0,
  "&:has(.MuiCheckbox-root)": { paddingLeft: theme.spacing(0.25) },
  "& .MuiCheckbox-root": { padding: theme.spacing(0.75) },
}));

export const ReceiptButton = styled(ButtonBase)(({ theme }) => ({
  width: "100%",
  minWidth: 0,
  minHeight: 60,
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) auto",
  gap: theme.spacing(1),
  justifyItems: "start",
  textAlign: "left",
  padding: theme.spacing(1, 1.25),
  borderRadius: 8,
  "&:hover, &[aria-expanded='true']": { backgroundColor: theme.palette.grey[50] },
  "&.Mui-focusVisible": { outline: `2px solid ${theme.palette.primary.main}`, outlineOffset: -2 },
  [theme.breakpoints.down("sm")]: { minHeight: 56, padding: theme.spacing(0.75, 0.5) },
}));

export const Name = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: theme.spacing(0.5),
}));

export const Student = styled(Typography)({ fontWeight: 700, overflowWrap: "anywhere" });
export const Amount = styled(Typography)({ fontWeight: 700, whiteSpace: "nowrap" });

export const Value = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  gap: theme.spacing(0.75),
  justifySelf: "end",
  [theme.breakpoints.down("sm")]: { gap: theme.spacing(0.25) },
}));

export const Breakdown = styled(Box)(({ theme }) => ({
  margin: theme.spacing(0, 1.5, 1),
  padding: theme.spacing(0.5, 1.25, 0.75),
  background: theme.palette.grey[50],
  borderRadius: 8,
  borderLeft: `3px solid ${theme.palette.grey[300]}`,
  [theme.breakpoints.down("sm")]: {
    margin: theme.spacing(0, 0.5, 0.5),
    padding: theme.spacing(0.25, 0.75, 0.5),
  },
}));

export const DetailsButton = styled(Button)(({ theme }) => ({
  marginTop: theme.spacing(0.5),
  padding: theme.spacing(0.5, 0.75),
}));
