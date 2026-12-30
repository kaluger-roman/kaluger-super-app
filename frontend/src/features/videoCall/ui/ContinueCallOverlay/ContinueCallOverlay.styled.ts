import { PlayArrow as PlayArrowIcon } from "@mui/icons-material";
import { Box, ButtonBase } from "@mui/material";

import { styled } from "@shared";

import { PIP_SHORT_WINDOW_QUERY } from "../../videoCall.constants";

const NARROW_PIP_TILE_QUERY = "@container call-pip-tile (max-width: 120px)";

// Above the pills: until the tap the tile shows nothing worth reading.
export const Overlay = styled(ButtonBase)<{ $compact: boolean }>(({ theme, $compact }) => ({
  position: "absolute",
  inset: 0,
  zIndex: 2,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: $compact ? 4 : "min(16px, 4%)",
  background: "rgba(0, 0, 0, 0.6)",
  "&:focus-visible": { outline: `2px solid ${theme.palette.common.white}`, outlineOffset: -2 },
  ...($compact && {
    [PIP_SHORT_WINDOW_QUERY]: { padding: 1 },
    [NARROW_PIP_TILE_QUERY]: { padding: 1 },
  }),
}));

export const Pill = styled(Box)<{ $compact: boolean }>(({ theme, $compact }) => ({
  display: "flex",
  alignItems: "center",
  gap: $compact ? 4 : "min(10px, 4%)",
  maxWidth: "100%",
  padding: $compact ? "4px 8px" : "min(14px, 4%) min(24px, 5%)",
  borderRadius: 999,
  background: theme.palette.common.white,
  color: theme.palette.primary.main,
  fontSize: $compact ? 11 : 16,
  fontWeight: 600,
  lineHeight: 1.3,
  textAlign: "left",
  overflowWrap: "anywhere",
  boxShadow: "0 8px 24px rgba(0, 0, 0, 0.35)",
  ...($compact && {
    [PIP_SHORT_WINDOW_QUERY]: { padding: "2px 4px", gap: 2, fontSize: 9 },
    [NARROW_PIP_TILE_QUERY]: { padding: 2, gap: 0 },
  }),
}));

export const Icon = styled(PlayArrowIcon)<{ $compact: boolean }>(({ $compact }) => ({
  flexShrink: 0,
  fontSize: $compact ? 16 : 28,
  ...($compact && {
    [PIP_SHORT_WINDOW_QUERY]: { fontSize: 11 },
    [NARROW_PIP_TILE_QUERY]: { fontSize: 14 },
  }),
}));

// An individual camera can be narrower than the text. Keep its icon and accessible name.
export const Label = styled("span")<{ $compact: boolean }>(({ $compact }) => ({
  minWidth: 0,
  overflowWrap: "anywhere",
  ...($compact && { [NARROW_PIP_TILE_QUERY]: { display: "none" } }),
}));
