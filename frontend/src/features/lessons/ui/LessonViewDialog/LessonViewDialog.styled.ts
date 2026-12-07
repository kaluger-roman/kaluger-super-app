import { Box, Dialog as MuiDialog, DialogContent, DialogTitle, dialogClasses } from "@mui/material";

import { CompactDialogActions, styled } from "@shared";

export const Dialog = styled(MuiDialog)<{ $isMobile: boolean }>(({ theme, $isMobile }) => {
  const cornerRadius = theme.shape.borderRadius;

  return {
    [`& .${dialogClasses.paper}`]: $isMobile
      ? { borderRadius: 0, overscrollBehaviorY: "contain" }
      : {
          borderRadius:
            typeof cornerRadius === "number" ? cornerRadius * 2 : `calc(2 * ${cornerRadius})`,
          // Keep the theme's height limit through its inclusive 600px media query.
          "@media not all and (max-width: 600px)": { maxHeight: "90vh" },
        },
  };
});

export const Title = styled(DialogTitle)<{ $isMobile: boolean }>(({ $isMobile }) => ({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  ...($isMobile && {
    boxSizing: "border-box",
    minHeight: 52,
    "&&": { padding: "10px 62px 10px 20px" },
  }),
}));

export const Content = styled(DialogContent)<{ $isMobile: boolean }>(({ $isMobile }) =>
  $isMobile ? { minHeight: 0, overscrollBehaviorY: "contain", "&&": { paddingTop: 8 } } : {}
);

export const ActionsBox = styled(Box)<{ $isMobile: boolean }>(({ theme, $isMobile }) =>
  $isMobile
    ? CompactDialogActions.panelStyles(theme)
    : { padding: theme.spacing(3), paddingTop: theme.spacing(1) }
);
