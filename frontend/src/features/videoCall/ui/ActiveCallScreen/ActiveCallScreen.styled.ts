import { Box, Typography } from "@mui/material";

import { styled } from "@shared";

import { CALL_SCREEN_BACKGROUND } from "../../videoCall.constants";

type RootProps = {
  $fullscreen: boolean;
  $hideCursor: boolean;
};

// Stacking order of the screen: stage < own PiP / fullscreen controls < connection banner. The
// hidden cursor is inherited: hidden bars take no pointers and a zoomed video drops its grab.
export const Root = styled(Box)<RootProps>(({ $fullscreen, $hideCursor }) => ({
  position: "relative",
  isolation: "isolate",
  width: "100%",
  height: "100%",
  display: "flex",
  flexDirection: "column",
  background: $fullscreen ? "#000000" : CALL_SCREEN_BACKGROUND,
  cursor: $hideCursor ? "none" : "auto",
}));

export const Header = styled(Box)({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 12,
  padding: "16px 20px",
});

export const HeaderInfo = styled(Box)({
  display: "flex",
  flexDirection: "column",
  flex: 1,
  minWidth: 0,
});

export const PeerName = styled(Typography)({
  color: "#ffffff",
  fontWeight: 600,
});

export const CallTimer = styled(Typography)({
  color: "rgba(255, 255, 255, 0.6)",
});

// The second tap of a double tap that left the mode lands where these buttons appear.
export const ControlsGuard = styled(Box)<{ $interactive: boolean }>(({ $interactive }) => ({
  pointerEvents: $interactive ? "auto" : "none",
}));
