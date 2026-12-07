import { Box, Paper, Typography } from "@mui/material";

import { styled } from "@shared";

export const StyledGrid = styled(Box)({
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
  gap: "16px",
});

export const StyledCard = styled(Paper)(({ theme }) => ({
  padding: "24px",
  borderRadius: "12px",
  border: `1px solid ${theme.palette.divider}`,
  textAlign: "center",
}));

export const StyledValue = styled(Typography)({
  fontWeight: 700,
  fontSize: "2rem",
});

export const StyledLabel = styled(Typography)(({ theme }) => ({
  color: theme.palette.text.secondary,
  marginTop: "4px",
}));

export const StyledMonitoring = styled("section")(({ theme }) => ({
  marginTop: theme.spacing(3),
}));

export const StyledHeading = styled("h2")(({ theme }) => ({
  ...theme.typography.h6,
  margin: theme.spacing(0, 0, 1.5),
}));

export const StyledMetrics = styled("dl")(({ theme }) => ({
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(150px, 100%), 1fr))",
  gap: theme.spacing(1.5),
  margin: 0,
  textAlign: "left",
  "& dt": {
    ...theme.typography.body2,
    color: theme.palette.text.secondary,
  },
  "& dd": {
    margin: theme.spacing(0.5, 0, 0),
    fontWeight: 600,
  },
}));
