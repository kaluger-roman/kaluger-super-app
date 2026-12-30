import { Box, ButtonBase } from "@mui/material";

import { styled } from "@shared";

// Above the pills: until the tap the tile shows nothing worth reading.
export const Overlay = styled(ButtonBase)<{ $compact: boolean }>(({ $compact }) => ({
  position: "absolute",
  inset: 0,
  zIndex: 2,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: $compact ? 4 : 16,
  background: "rgba(0, 0, 0, 0.6)",
}));

export const Pill = styled(Box)<{ $compact: boolean }>(({ theme, $compact }) => ({
  display: "flex",
  alignItems: "center",
  gap: $compact ? 4 : 10,
  maxWidth: "100%",
  padding: $compact ? "4px 8px" : "14px 24px 14px 18px",
  borderRadius: 999,
  background: theme.palette.common.white,
  color: theme.palette.primary.main,
  fontSize: $compact ? 11 : 16,
  fontWeight: 600,
  lineHeight: 1.3,
  textAlign: "left",
  boxShadow: "0 8px 24px rgba(0, 0, 0, 0.35)",
  "& .MuiSvgIcon-root": {
    flexShrink: 0,
    fontSize: $compact ? 16 : 28,
  },
}));
