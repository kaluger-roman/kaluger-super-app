import { Box, IconButton } from "@mui/material";

import { styled } from "@shared";

import { COARSE_POINTER_QUERY } from "./LessonsFilters.constants";

export const Container = styled(Box)(({ theme }) => ({
  marginTop: theme.spacing(2),
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(1),
}));

export const Row = styled(Box)(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  gap: theme.spacing(1.5),
  alignItems: "center",
}));

export const SwitchWithInfo = styled(Box)({
  display: "inline-flex",
  alignItems: "center",
  "& .MuiFormControlLabel-root": { marginRight: 0 },
});

export const PaymentPresets = styled(Row)({
  display: "contents",
  [`@media ${COARSE_POINTER_QUERY}`]: {
    display: "flex",
    flex: "1 1 0",
    minWidth: 0,
  },
});

export const DatePickers = styled("div")(({ theme }) => ({
  display: "contents",
  [`@media ${COARSE_POINTER_QUERY}`]: {
    display: "grid",
    flex: "0 0 100%",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 11rem), 1fr))",
    gap: theme.spacing(1.5),
  },
}));

export const DatePickerBox = styled(Box)({
  width: 160,
  [`@media ${COARSE_POINTER_QUERY}`]: {
    width: "auto",
    minWidth: 0,
  },
});

export const ResetButton = styled(IconButton)<{ $hidden: boolean }>(({ $hidden }) => ({
  // Reserve the control's space before a period is active.
  visibility: $hidden ? "hidden" : undefined,
}));
