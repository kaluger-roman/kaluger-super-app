import { Box, ButtonBase, Typography } from "@mui/material";

import { styled } from "@shared";

import { PIP_SHORT_WINDOW_QUERY } from "../../videoCall.constants";

export const Tile = styled(Box)({
  display: "grid",
  gridTemplateRows: "minmax(0, 1fr) auto",
  minWidth: 0,
  minHeight: 0,
  overflow: "hidden",
  border: "1px solid rgba(255,255,255,0.12)",
  borderRadius: 9,
  background: "#10231a",
  containerType: "inline-size",
  containerName: "call-pip-tile",
  [PIP_SHORT_WINDOW_QUERY]: { display: "flex", flexDirection: "column" },
});

export const Content = styled(Box)({
  position: "relative",
  minWidth: 0,
  minHeight: 0,
  display: "grid",
  placeItems: "center",
  overflow: "hidden",
  [PIP_SHORT_WINDOW_QUERY]: { flex: "1 1 0", alignSelf: "stretch" },
});

export const VideoElement = styled("video")<{ $share: boolean; $mirrored: boolean }>(
  ({ $share, $mirrored }) => ({
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    objectFit: $share ? "contain" : "cover",
    transform: $mirrored ? "scaleX(-1)" : "none",
    background: $share ? "#07100b" : "transparent",
  })
);

export const Placeholder = styled(Box)({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: 5,
  minWidth: 0,
  maxWidth: "100%",
  padding: "4px 5px",
  "@container call-pip-tile (max-width: 120px)": {
    padding: "1px 3px",
  },
  [PIP_SHORT_WINDOW_QUERY]: { gap: 1, padding: 1 },
});

export const Avatar = styled(Box)({
  flexShrink: 0,
  "@container call-pip (max-height: 172px)": {
    display: "none",
  },
  "@container call-pip-tile (max-width: 120px)": {
    display: "none",
  },
});

export const PlaceholderLabel = styled(Typography)<{ $interrupted: boolean }>(
  ({ $interrupted }) => ({
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    color: $interrupted ? "#fbcf78" : "rgba(255,255,255,0.78)",
    fontSize: 11,
    lineHeight: 1.25,
    textAlign: "center",
    overflowWrap: "anywhere",
    "& svg": {
      flexShrink: 0,
      fontSize: 14,
    },
    [PIP_SHORT_WINDOW_QUERY]: {
      gap: 1,
      fontSize: 9,
      lineHeight: 1.1,
      "& svg": { fontSize: 11 },
    },
  })
);

export const Caption = styled(Box)({
  minWidth: 0,
  backgroundColor: "rgba(0,0,0,0.20)",
  padding: "4px 6px",
  [PIP_SHORT_WINDOW_QUERY]: { padding: "1px 3px", flexShrink: 0 },
});

export const NameLine = styled(Box)({
  minWidth: 0,
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: 4,
  minHeight: 17,
  [PIP_SHORT_WINDOW_QUERY]: { minHeight: 11, gap: 2 },
});

export const Name = styled(Typography)({
  flex: "1 1 0",
  minWidth: 0,
  color: "#fff",
  fontSize: 12,
  fontWeight: 600,
  lineHeight: 1.25,
  [PIP_SHORT_WINDOW_QUERY]: { fontSize: 10, lineHeight: 1.1 },
});

export const Badge = styled(Box)<{ $kind: "muted" | "share" }>(({ theme, $kind }) => ({
  display: "inline-flex",
  flexShrink: 0,
  gap: 3,
  alignItems: "center",
  justifyContent: "center",
  background: $kind === "muted" ? theme.palette.error.main : theme.palette.primary.dark,
  borderRadius: 12,
  padding: $kind === "muted" ? 2 : "2px 5px",
  color: "#fff",
  fontSize: 10,
  fontWeight: 500,
  lineHeight: 1,
  "& svg": {
    fontSize: 13,
  },
  [PIP_SHORT_WINDOW_QUERY]: { padding: "1px 2px", gap: 1, "& svg": { fontSize: 10 } },
}));

export const ShareText = styled("span")({
  "@container call-pip (max-width: 250px)": {
    display: "none",
  },
});

export const AudioStatus = styled(Typography)({
  display: "flex",
  alignItems: "flex-start",
  gap: 3,
  color: "#fbcf78",
  fontSize: 10,
  lineHeight: 1.25,
  overflowWrap: "anywhere",
  marginTop: 4,
  "& svg": {
    flexShrink: 0,
    fontSize: 12,
  },
  [PIP_SHORT_WINDOW_QUERY]: {
    marginTop: 1,
    gap: 1,
    fontSize: 9,
    lineHeight: 1.1,
    alignItems: "center",
    "& svg": { fontSize: 10 },
  },
});

export const FullAudioStatusText = styled("span")({
  minWidth: 0,
  "@container call-pip-tile (max-width: 120px)": {
    display: "none",
  },
});

export const CompactAudioStatusText = styled("span")({
  display: "none",
  minWidth: 0,
  "@container call-pip-tile (max-width: 120px)": {
    display: "inline",
  },
  [PIP_SHORT_WINDOW_QUERY]: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
});

export const ContinueButton = styled(ButtonBase)({
  position: "absolute",
  inset: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 3,
  padding: 4,
  background: "rgba(0,0,0,0.75)",
  color: "#fff",
  fontSize: 11,
  lineHeight: 1.15,
  textAlign: "center",
  "& svg": { flexShrink: 0, fontSize: 14 },
  "&:focus-visible": { outline: "2px solid currentColor", outlineOffset: -2 },
  [PIP_SHORT_WINDOW_QUERY]: { fontSize: 9, padding: 1, gap: 1, "& svg": { fontSize: 11 } },
});
