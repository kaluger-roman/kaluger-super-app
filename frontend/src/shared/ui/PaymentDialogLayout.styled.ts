import { DialogActions, DialogContent } from "@mui/material";

import { styled } from "../lib";

export const Body = styled(DialogContent)(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(2),
  minWidth: 0,
  paddingBottom: theme.spacing(2.5),
  [theme.breakpoints.down("sm")]: {
    paddingBottom: theme.spacing(2),
  },
}));

export const Actions = styled(DialogActions)(({ theme }) => ({
  flexWrap: "wrap",
  justifyContent: "space-between",
  gap: theme.spacing(1),
  borderTop: `1px solid ${theme.palette.divider}`,
  padding: theme.spacing(1.5, 3),
  "& > :not(:first-of-type)": { marginLeft: 0 },
  "& .MuiButton-contained.Mui-disabled": {
    background: theme.palette.action.disabledBackground,
    color: theme.palette.action.disabled,
  },
  [theme.breakpoints.down("sm")]: {
    padding: theme.spacing(1.5, 2.5),
  },
}));
