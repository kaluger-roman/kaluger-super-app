import { IconButton, buttonClasses } from "@mui/material";
import type { CSSObject, Theme } from "@mui/material/styles";

import { styled } from "../lib";

export const panelStyles = (theme: Theme): CSSObject => ({
  flexShrink: 0,
  touchAction: "pan-x pinch-zoom",
  // Short viewports may need to scroll the dialog surface to reach every action.
  "@media (max-height: 220px)": {
    touchAction: "auto",
  },
  padding: theme.spacing(1, 2.5, 1.75),
  borderTop: `1px solid ${theme.palette.divider}`,
  [theme.breakpoints.down(360)]: {
    paddingInline: theme.spacing(2),
  },
});

export const rowStyles = (theme: Theme, secondary = false, compact = false): CSSObject => ({
  display: "flex",
  columnGap: theme.spacing(1),
  rowGap: 6,
  flexWrap: "wrap",
  [`& > .${buttonClasses.root}`]: {
    flex: secondary || compact ? "1 1 max-content" : "1 1 0",
    ...((secondary || compact) && { width: "auto" }),
    minWidth: 44,
    maxWidth: "100%",
    minHeight: 38,
    lineHeight: 1.5,
    paddingBlock: 6,
    paddingInline: compact ? 4 : 7,
    ...(compact && { fontSize: "0.8125rem" }),
    overflowWrap: "anywhere",
    "&::after": {
      content: '""',
      position: "absolute",
      inset: "-3px 0",
    },
  },
  // The outlined button's pseudo-element starts inside its 1px border.
  [`& > .${buttonClasses.outlined}::after`]: {
    inset: "-4px -1px",
  },
  [`& .${buttonClasses.startIcon}`]:
    secondary || compact
      ? { display: "none" }
      : { [theme.breakpoints.down(375)]: { display: "none" } },
  [theme.breakpoints.down(360)]: {
    columnGap: 6,
    [`& > .${buttonClasses.root}`]: {
      paddingInline: compact ? 2 : 5,
      ...(compact && { fontSize: "0.75rem" }),
    },
  },
});

export const CloseButton = styled(IconButton)(({ theme }) => ({
  position: "absolute",
  top: 10,
  right: 16,
  width: 32,
  height: 32,
  borderRadius: 12,
  color: theme.palette.text.primary,
  backgroundColor: theme.palette.action.hover,
  "&::after": {
    content: '""',
    position: "absolute",
    inset: -6,
  },
}));
