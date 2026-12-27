import { Box, Typography, Card, CardContent, ButtonBase } from "@mui/material";

import { styled } from "@shared";

export const Movements = styled(Box)(({ theme }) => ({
  width: "100%",
  display: "grid",
  gridTemplateColumns: "repeat(4,minmax(0,1fr))",
  gap: theme.spacing(2),
  [theme.breakpoints.down("lg")]: { gridTemplateColumns: "repeat(2,minmax(0,1fr))" },
  [theme.breakpoints.down("sm")]: {
    gridTemplateColumns: "1fr",
    gap: theme.spacing(1.5),
    "& .MuiCardContent-root:last-child": { padding: theme.spacing(1.75, 2) },
    "& .MuiTypography-h6": { marginBottom: theme.spacing(0.75) },
    "& .MuiTypography-h4": { fontSize: "1.25rem", marginBottom: theme.spacing(0.25) },
  },
}));
export const StatBox = styled(Box)({
  minWidth: 0,
  "& > .MuiCard-root": { height: "100%" },
});

export const GreenCard = styled(Card)({
  backgroundColor: "#e8f5e8",
});

export const GreenCardContent = styled(CardContent)(({ theme }) => ({
  "& .icon": {
    color: "#2E7D47",
    marginRight: theme.spacing(1),
  },
}));

export const GreenTitle = styled(Typography)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  marginBottom: theme.spacing(2),
}));

export const GreenAmount = styled(Typography)(({ theme }) => ({
  color: "#2E7D47",
  fontWeight: "bold",
  marginBottom: theme.spacing(1),
}));

export const TealCard = styled(Card)({
  backgroundColor: "#e0f2f1",
});

export const TealCardContent = styled(CardContent)(({ theme }) => ({
  "& .icon": {
    color: "#00695c",
    marginRight: theme.spacing(1),
  },
}));

export const TealTitle = styled(Typography)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  marginBottom: theme.spacing(2),
}));

export const TealAmount = styled(Typography)(({ theme }) => ({
  color: "#00695c",
  fontWeight: "bold",
  marginBottom: theme.spacing(1),
}));

export const RefundCard = styled(Card)({
  backgroundColor: "#fbeeea",
  "& .MuiCardContent-root .icon": { color: "#983e36" },
});

export const NetCard = styled(Card)({
  backgroundColor: "#edf2fa",
  "& .MuiCardContent-root .icon": { color: "#263f65" },
});

export const RefundAmount = styled(TealAmount)({ color: "#983e36" });
export const NetAmount = styled(TealAmount)({ color: "#263f65" });

export const HistoryLink = styled(ButtonBase)(({ theme }) => ({
  display: "inline-flex",
  alignItems: "center",
  gap: theme.spacing(0.25),
  marginTop: theme.spacing(1),
  padding: theme.spacing(0.25, 0),
  color: "#00695c",
  fontSize: "0.875rem",
  fontWeight: 600,
  borderRadius: 4,
  "&:hover": {
    textDecoration: "underline",
  },
  "&.Mui-focusVisible": {
    outline: "2px solid #00695c",
    outlineOffset: 2,
  },
}));
