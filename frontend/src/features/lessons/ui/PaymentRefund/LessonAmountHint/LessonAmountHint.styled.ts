import { Box, ButtonBase, Popper, tooltipClasses } from "@mui/material";

import { styled } from "@shared";

export const Trigger = styled(ButtonBase)(({ theme }) => ({
  color: "#a45e00",
  gap: theme.spacing(0.375),
  borderRadius: theme.shape.borderRadius,
  padding: "2px 4px",
  fontSize: "0.75rem",
  fontWeight: 600,
  whiteSpace: "nowrap",
  "&::after": { content: '""', position: "absolute", inset: "-6px -2px" },
  "& .MuiSvgIcon-root": { fontSize: 18 },
  "&:hover": { backgroundColor: "#fff3cf" },
  "&:focus-visible": { outline: "2px solid currentColor", outlineOffset: 1 },
}));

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
