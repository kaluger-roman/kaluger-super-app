import {
  Alert,
  alertClasses,
  Button,
  buttonBaseClasses,
  buttonClasses,
  IconButton,
} from "@mui/material";

import { STATUS_BANNER_COLORS } from "./StatusBanner.constants";
import { styled } from "../../lib";

export const Root = styled(Alert)<{ $tone: keyof typeof STATUS_BANNER_COLORS }>(({
  theme,
  $tone,
}) => {
  const colors = STATUS_BANNER_COLORS[$tone];

  return {
    "--banner-detail": colors.detail,
    "--banner-icon": colors.icon,
    "--banner-icon-surface": colors.iconSurface,
    alignItems: "center",
    boxSizing: "border-box",
    gap: 11,
    minWidth: 0,
    padding: 14,
    border: `1px solid ${colors.border}`,
    borderRadius: 14,
    backgroundColor: colors.surface,
    color: colors.title,
    boxShadow: "0 2px 6px rgb(27 55 38 / 6%)",
    [`& .${alertClasses.icon}`]: {
      display: "grid",
      placeItems: "center",
      flex: "0 0 32px",
      width: 32,
      height: 32,
      margin: 0,
      padding: 0,
      borderRadius: 9,
      backgroundColor: "var(--banner-icon-surface)",
      color: "var(--banner-icon)",
      opacity: 1,
    },
    [`& .${alertClasses.message}`]: {
      flex: 1,
      padding: 0,
      overflow: "visible",
    },
    [`& .${alertClasses.action}`]: {
      flexShrink: 0,
      margin: 0,
      padding: 0,
    },
    [`& .${buttonBaseClasses.focusVisible}`]: {
      outline: "2px solid #275d8c",
      outlineOffset: 2,
    },
    [theme.breakpoints.down("sm")]: {
      alignItems: "flex-start",
      flexGrow: 1,
    },
    [theme.breakpoints.down(400)]: {
      padding: 11,
    },
  };
});

export const Main = styled("div")(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "10px 18px",
  [theme.breakpoints.down("sm")]: {
    flexDirection: "column",
    alignItems: "flex-start",
  },
}));

export const Copy = styled("div")(({ theme }) => ({
  flex: "1 1 min(100%, 16rem)",
  minWidth: 0,
  overflowWrap: "anywhere",
  [theme.breakpoints.down("sm")]: {
    flexBasis: "auto",
  },
}));

export const Title = styled("div")(({ theme }) => ({
  color: "inherit",
  fontSize: "0.875rem",
  fontWeight: theme.typography.fontWeightMedium,
  lineHeight: 1.4,
}));

export const Detail = styled("p")({
  margin: "4px 0 0",
  color: "var(--banner-detail)",
  fontSize: "0.8125rem",
});

export const Action = styled(Button)(({ theme }) => ({
  flexShrink: 0,
  maxWidth: "100%",
  minHeight: 38,
  padding: "7px 12px",
  border: "1px solid transparent",
  borderRadius: 9,
  backgroundColor: "#29683f",
  color: theme.palette.common.white,
  fontWeight: theme.typography.fontWeightMedium,
  lineHeight: 1.4,
  overflowWrap: "anywhere",
  transitionProperty: "box-shadow",
  "&:hover": {
    backgroundColor: theme.palette.primary.dark,
  },
  [`&.${buttonClasses.disabled}`]: {
    borderColor: "#aec5db",
    backgroundColor: "#e2edfa",
    color: "#405b73",
  },
  "@media (pointer: coarse)": {
    minHeight: 44,
  },
}));

export const Dismiss = styled(IconButton)({
  width: 32,
  height: 32,
  padding: 0,
  borderRadius: 9,
  color: "var(--banner-icon)",
  transitionProperty: "box-shadow",
  "&:hover": {
    backgroundColor: "var(--banner-icon-surface)",
  },
  "@media (pointer: coarse)": {
    width: 44,
    height: 44,
  },
});
