import { Box } from "@mui/material";

import { styled } from "@shared";

import type { CallPipShareSide } from "./CallPictureInPicture.types";
import { CALL_SCREEN_BACKGROUND, PIP_SHORT_WINDOW_QUERY } from "../../videoCall.constants";

export const Root = styled(Box)({
  boxSizing: "border-box",
  width: "100%",
  height: "100%",
  minWidth: 0,
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
  gap: 8,
  padding: 8,
  background: CALL_SCREEN_BACKGROUND,
  color: "#fff",
  overflow: "hidden",
  containerType: "size",
  containerName: "call-pip",
  [PIP_SHORT_WINDOW_QUERY]: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) 72px",
    gridTemplateRows: "auto minmax(0, 1fr)",
    gap: "0 4px",
    padding: 2,
  },
});

export const StatusLine = styled(Box)({
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
  gap: 6,
  color: "#fbcf78",
  fontSize: 11,
  fontWeight: 500,
  lineHeight: 1.3,
  textAlign: "center",
  [PIP_SHORT_WINDOW_QUERY]: {
    display: "block",
    gridColumn: "1 / -1",
    gridRow: 1,
    minWidth: 0,
    fontSize: 10,
    lineHeight: "12px",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
});

export const StatusDot = styled(Box)({
  width: 7,
  height: 7,
  borderRadius: "50%",
  flexShrink: 0,
  background: "currentColor",
  [PIP_SHORT_WINDOW_QUERY]: { display: "inline-block", marginRight: 3 },
});

export const Tiles = styled(Box)<{ $shareSide: CallPipShareSide }>(({ $shareSide }) => {
  const incoming = $shareSide === "peer";
  const pair = "repeat(2, minmax(0, 1fr))";
  return {
    display: "grid",
    position: "relative",
    minHeight: 0,
    minWidth: 0,
    flex: 1,
    gap: 6,
    gridTemplateColumns: incoming ? "minmax(0, 2fr) minmax(0, 1fr)" : pair,
    gridTemplateRows: incoming ? pair : "minmax(0, 1fr)",
    '& [data-sharing="true"]': { gridRow: "1 / -1" },
    "@container call-pip (max-aspect-ratio: 1 / 1)": {
      gridTemplateColumns: incoming ? pair : "minmax(0, 1fr)",
      gridTemplateRows: incoming ? "minmax(0, 2fr) minmax(0, 1fr)" : pair,
      '& [data-sharing="true"]': { gridColumn: "1 / -1", gridRow: "1" },
    },
    [PIP_SHORT_WINDOW_QUERY]: {
      gridColumn: 1,
      gridRow: 2,
      gap: 3,
      ...(incoming && {
        gridTemplateColumns: "minmax(0, 2fr) repeat(2, minmax(0, 1fr))",
        gridTemplateRows: "minmax(0, 1fr)",
      }),
    },
  };
});
