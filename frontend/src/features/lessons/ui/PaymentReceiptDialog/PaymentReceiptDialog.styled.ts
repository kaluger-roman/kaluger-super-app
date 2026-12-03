import { Box } from "@mui/material";

import { styled } from "@shared";

export const Controls = styled(Box)(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: theme.spacing(1),
  [theme.breakpoints.down("sm")]: {
    "& > .MuiButton-root": { flexGrow: 1 },
  },
}));
