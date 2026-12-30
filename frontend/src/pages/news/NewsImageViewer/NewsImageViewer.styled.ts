import { Dialog } from "@mui/material";

import { styled } from "@shared";

export const DialogTop = styled("div")({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  overflowWrap: "anywhere",
  padding: "8px 12px 8px 20px",
  fontWeight: 600,
});

export const ImageDialog = styled(Dialog)(({ theme }) => ({
  [theme.breakpoints.down("sm")]: {
    "& .MuiDialog-paper": {
      margin: 0,
      width: "100%",
      maxWidth: "none",
      height: "100%",
      maxHeight: "none",
      borderRadius: 0,
    },
  },
}));

export const DialogHint = styled("p")(({ theme }) => ({
  display: "none",
  [theme.breakpoints.down("sm")]: {
    display: "block",
    margin: 0,
    padding: "0 20px 14px",
    color: "#668073",
    fontSize: 13,
  },
}));

export const DialogViewport = styled("div")(({ theme }) => ({
  overflow: "auto",
  background: "#e8f4eb",
  [theme.breakpoints.down("sm")]: {
    flex: 1,
    display: "flex",
    alignItems: "safe center",
    overscrollBehavior: "contain",
  },
}));

export const DialogImage = styled("img")(({ theme }) => ({
  display: "block",
  minWidth: "100%",
  width: "auto",
  height: "auto",
  [theme.breakpoints.down("sm")]: { minWidth: 820, maxWidth: "none", flexShrink: 0 },
}));
