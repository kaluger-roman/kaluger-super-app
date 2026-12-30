import { Container, Box, Typography } from "@mui/material";

import { styled } from "@shared";

export const StyledContainer = styled(Container)({
  paddingTop: "32px",
  paddingBottom: "32px",
});

export const HeaderBox = styled(Box)({
  marginBottom: "24px",
});

export const SettingsStack = styled(Box)(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  gap: "16px",
  // Keep the last setting reachable above the persistent session status Snackbar.
  paddingBottom: theme.spacing(14),
  [theme.breakpoints.down("sm")]: { paddingBottom: theme.spacing(20) },
}));

export const StyledTitle = styled(Typography)({
  fontWeight: 700,
});
