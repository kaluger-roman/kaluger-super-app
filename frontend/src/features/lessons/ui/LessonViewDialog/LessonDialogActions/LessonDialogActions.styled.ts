import { Box } from "@mui/material";

import { CompactDialogActions, styled } from "@shared";

export const Root = styled(Box)<{ $isMobile: boolean; $hasCall: boolean }>(({
  theme,
  $isMobile,
  $hasCall,
}) => {
  const mobileAreas = $hasCall
    ? '"call primary" "management management"'
    : '"primary primary" "management management"';
  const desktopAreas = $hasCall ? '"call call" "management primary"' : '"management primary"';

  return {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gridTemplateAreas: $isMobile ? mobileAreas : desktopAreas,
    columnGap: theme.spacing(1),
    rowGap: $isMobile ? 6 : theme.spacing(1),
    width: "100%",
  };
});

export const CallAction = styled(Box)<{ $isMobile: boolean }>(({ theme, $isMobile }) => ({
  gridArea: "call",
  ...($isMobile ? CompactDialogActions.rowStyles(theme) : { marginBottom: theme.spacing(1) }),
}));

export const ActionsGroup = styled(Box)<{ $isMobile: boolean; $management?: boolean }>(
  ({ theme, $isMobile, $management }) => ({
    gridArea: $management ? "management" : "primary",
    ...($isMobile
      ? CompactDialogActions.rowStyles(theme, $management)
      : { display: "flex", flexDirection: "column", gap: theme.spacing(1) }),
  })
);
