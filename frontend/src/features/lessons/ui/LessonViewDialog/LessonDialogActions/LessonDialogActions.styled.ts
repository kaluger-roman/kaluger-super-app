import { Box, buttonClasses } from "@mui/material";

import { CompactDialogActions, styled } from "@shared";

export const Root = styled(Box)<{ $isMobile: boolean; $hasCall: boolean; $hasRefund: boolean }>(({
  theme,
  $isMobile,
  $hasCall,
  $hasRefund,
}) => {
  const mobileAreas = $hasCall
    ? '"call primary" "management management"'
    : '"primary primary" "management management"';
  const desktopAreas = $hasCall ? '"call call" "management primary"' : '"management primary"';

  return {
    display: "grid",
    gridTemplateColumns:
      $isMobile && $hasCall && $hasRefund
        ? "minmax(0, 1fr) minmax(0, 2fr)"
        : "repeat(2, minmax(0, 1fr))",
    gridTemplateAreas: $isMobile ? mobileAreas : desktopAreas,
    columnGap: theme.spacing(1),
    rowGap: $isMobile ? 6 : theme.spacing(1),
    width: "100%",
  };
});

const desktopCompactStyles = (compact: boolean) =>
  compact ? { [`& > .${buttonClasses.root}`]: { minHeight: 42, paddingBlock: 6 } } : {};

export const CallAction = styled(Box)<{ $isMobile: boolean; $compact: boolean }>(
  ({ theme, $isMobile, $compact }) => ({
    gridArea: "call",
    ...($isMobile
      ? CompactDialogActions.rowStyles(theme, false, $compact)
      : { marginBottom: theme.spacing(1), ...desktopCompactStyles($compact) }),
  })
);

export const ActionsGroup = styled(Box)<{
  $isMobile: boolean;
  $management?: boolean;
  $compact: boolean;
}>(({ theme, $isMobile, $management, $compact }) => ({
  gridArea: $management ? "management" : "primary",
  ...($isMobile
    ? CompactDialogActions.rowStyles(theme, $management, $compact)
    : {
        display: "flex",
        flexDirection: "column",
        gap: theme.spacing(1),
        ...desktopCompactStyles($compact),
      }),
}));
