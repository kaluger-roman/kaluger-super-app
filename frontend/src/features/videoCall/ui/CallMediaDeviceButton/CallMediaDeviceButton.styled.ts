import { styled } from "@shared";

import { PIP_SHORT_WINDOW_QUERY } from "../../videoCall.constants";

export const Action = styled("span")({
  display: "flex",
  minWidth: 0,
  minHeight: 0,
  position: "relative",
});

export const DeviceStatus = styled("span")(({ theme }) => ({
  position: "absolute",
  top: -2,
  right: -2,
  display: "grid",
  placeItems: "center",
  width: 18,
  height: 18,
  borderRadius: "50%",
  color: theme.palette.warning.light,
  background: "#18211d",
  pointerEvents: "none",
  "& svg": { fontSize: 14 },
  [PIP_SHORT_WINDOW_QUERY]: {
    width: 12,
    height: 12,
    top: -1,
    right: -1,
    "& svg": { fontSize: 10 },
  },
}));

export const StatusText = styled("span")({
  position: "absolute",
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: "hidden",
  clip: "rect(0, 0, 0, 0)",
  whiteSpace: "nowrap",
  border: 0,
});
