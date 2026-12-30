import { Box } from "@mui/material";

import { styled } from "@shared";

export const StageBox = styled(Box)<{ $fullscreen: boolean; $sharing: boolean }>(
  ({ $fullscreen, $sharing }) => ({
    position: "relative",
    isolation: "isolate",
    flex: 1,
    display: $sharing ? "grid" : "flex",
    ...($sharing && {
      gridTemplateAreas: '"screen peer" "screen self"',
      gridTemplateColumns: "minmax(0, 1fr) clamp(120px, 22%, 320px)",
      gridTemplateRows: "repeat(2, minmax(0, 1fr))",
      gap: $fullscreen ? 4 : 10,
      "@media (orientation: portrait)": {
        gridTemplateAreas: '"screen screen" "peer self"',
        gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
        gridTemplateRows: "minmax(0, 1fr) min(30%, 240px)",
      },
    }),
    alignItems: "center",
    justifyContent: "center",
    padding: $fullscreen ? 0 : "0 20px",
    minHeight: 0,
  })
);

const cameraBox = { minWidth: 0, minHeight: 0, height: "100%", width: "100%", gridArea: "peer" };
export const PeerCamera = styled(Box)<{ $fullscreen: boolean }>(({ $fullscreen }) => ({
  ...cameraBox,
  touchAction: $fullscreen ? "none" : "manipulation",
}));
export const LocalScreen = styled(Box)({
  ...cameraBox,
  gridArea: "screen",
  touchAction: "manipulation",
});
type RemoteWrapProps = {
  $compact: boolean;
  $screen: boolean;
  $fullscreen: boolean;
  $interrupted: boolean;
};

// A shared screen gets the full stage height: a portrait window in a 16:9 box is tiny on a phone.
// An interrupted peer gets a taller tile on a phone: a 16:9 strip has no room for the status and
// notice.
export const RemoteWrap = styled(Box)<RemoteWrapProps>(
  ({ $screen, $fullscreen, $interrupted, $compact }) => ({
    width: "100%",
    maxWidth: $fullscreen || $screen ? "none" : 1040,
    aspectRatio: $screen || $fullscreen || $compact ? "auto" : "16 / 9",
    alignSelf: $screen || $fullscreen || $compact ? "stretch" : "auto",
    maxHeight: "100%",
    minHeight: 0,
    minWidth: 0,
    ...($screen && { gridArea: "screen" }),
    ...($compact && cameraBox),
    // A double tap toggles the mode instead of zooming the page, and taps are not delayed. In the
    // mode a pinch must not zoom the page either: only a shared screen zooms, inside the video.
    touchAction: $fullscreen ? "none" : "manipulation",
    "@media (max-width: 600px) and (orientation: portrait)":
      $interrupted && !$fullscreen && !$compact && !$screen ? { aspectRatio: "5 / 4" } : {},
  })
);

export const LocalPip = styled(Box)<{ $compact: boolean }>(({ $compact }) =>
  $compact
    ? { ...cameraBox, gridArea: "self" }
    : {
        position: "absolute",
        right: 36,
        bottom: 24,
        width: 220,
        height: 132,
        zIndex: 1,
        boxShadow: "0 10px 30px rgba(0, 0, 0, 0.5)",
        borderRadius: 16,
        "@media (max-width: 600px)": {
          right: 16,
          bottom: 16,
          width: 118,
          height: 158,
        },
      }
);

export const BannerSlot = styled(Box)({
  position: "absolute",
  top: 12,
  left: "50%",
  transform: "translateX(-50%)",
  zIndex: 3,
  width: "max-content",
  maxWidth: "90%",
});
