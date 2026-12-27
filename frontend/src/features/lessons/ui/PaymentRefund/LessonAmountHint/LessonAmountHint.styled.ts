import { Box, IconButton, Popper, tooltipClasses } from "@mui/material";

import { styled } from "@shared";

export const Trigger = styled(IconButton)({
  color: "#a45e00",
  width: 18,
  height: 18,
  padding: 0,
  marginLeft: -2,
  "&::after": { content: '""', position: "absolute", inset: -9 },
  "& .MuiSvgIcon-root": { fontSize: 18 },
  "&:hover": { backgroundColor: "#fff3cf" },
  "&:focus-visible": { outline: "2px solid currentColor", outlineOffset: 1 },
});

export const HintPopper = styled(Popper)(({ theme }) => ({
  [`& .${tooltipClasses.tooltip}`]: {
    background: "#253e33",
    color: "#fff",
    borderRadius: 10,
    fontSize: "0.875rem",
    padding: theme.spacing(1.25, 1.75),
    maxWidth: 270,
    boxShadow: theme.shadows[3],
  },
  [`& .${tooltipClasses.arrow}`]: { color: "#253e33" },
}));

export const Amounts = styled(Box)(({ theme }) => ({
  minWidth: 204,
  display: "grid",
  gridTemplateColumns: "1fr auto",
  gap: theme.spacing(0.5, 2),
  fontVariantNumeric: "tabular-nums",
  lineHeight: 1.55,
  "& > :nth-of-type(even)": { textAlign: "right", whiteSpace: "nowrap" },
}));

export const BalanceRow = styled(Box)(({ theme }) => ({
  gridColumn: "1 / -1",
  display: "grid",
  gridTemplateColumns: "1fr auto",
  columnGap: theme.spacing(2),
  "& > :last-child": { textAlign: "right", whiteSpace: "nowrap" },
}));
