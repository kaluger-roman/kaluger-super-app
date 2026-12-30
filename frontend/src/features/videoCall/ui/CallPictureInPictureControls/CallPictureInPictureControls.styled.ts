import { Box } from "@mui/material";

import { styled } from "@shared";

import { PIP_SHORT_WINDOW_QUERY } from "../../videoCall.constants";

export const Controls = styled(Box)<{ $screenSupported: boolean }>(({ $screenSupported }) => ({
  minWidth: 0,
  flexShrink: 0,
  display: "grid",
  gridTemplateColumns: `repeat(${$screenSupported ? 5 : 4}, minmax(0, 40px))`,
  gap: 8,
  justifyContent: "center",
  alignItems: "center",
  paddingTop: 1,
  "& .MuiIconButton-root": {
    width: "100%",
    minWidth: 0,
    padding: 0,
  },
  "@container call-pip (max-width: 205px)": {
    gap: 5,
  },
  [PIP_SHORT_WINDOW_QUERY]: {
    gridColumn: 2,
    gridRow: 2,
    minHeight: 0,
    gridTemplateColumns: `repeat(${$screenSupported ? 3 : 2}, minmax(0, 1fr))`,
    gridTemplateRows: "repeat(2, minmax(0, 1fr))",
    gap: 2,
    paddingTop: 0,
    alignItems: "stretch",
    "& .MuiIconButton-root": {
      height: "100%",
      minHeight: 0,
      borderRadius: 999,
      "& svg": { fontSize: 18 },
    },
  },
}));
