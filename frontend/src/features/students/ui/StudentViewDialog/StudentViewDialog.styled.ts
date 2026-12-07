import { Box, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from "@mui/material";

import { CompactDialogActions, styled } from "@shared";

// inline-flex с gap'ом для эмоджи: пробел между глифом эмодзи и текстом
// нестабилен на разных шрифтах.
export const SectionTitle = styled(Typography)(({ theme }) => ({
  fontWeight: 600,
  marginBottom: theme.spacing(1),
  display: "inline-flex",
  alignItems: "center",
  gap: theme.spacing(1),
}));

export const SectionEmoji = styled("span")({
  display: "inline-block",
  lineHeight: 1,
});

export const IconRow = styled(Typography)(({ theme }) => ({
  display: "inline-flex",
  alignItems: "center",
  gap: theme.spacing(1),
}));

export const Title = styled(DialogTitle)(({ theme }) => ({
  [theme.breakpoints.down("sm")]: {
    boxSizing: "border-box",
    minHeight: 52,
    padding: theme.spacing(1.25, 7.75, 1.25, 2.5),
  },
}));

export const Content = styled(DialogContent)(({ theme }) => ({
  [theme.breakpoints.down("sm")]: {
    minHeight: 0,
    overscrollBehaviorY: "contain",
    borderBottom: 0,
  },
}));

export const ActionsContainer = styled(DialogActions)<{ $hasCall: boolean }>(
  ({ theme, $hasCall }) => ({
    padding: theme.spacing(1, 3, 3),
    display: "grid",
    gridTemplateColumns: "auto auto",
    justifyContent: "stretch",
    gridTemplateAreas: $hasCall ? '"call primary" "management primary"' : '"management primary"',
    columnGap: theme.spacing(3),
    rowGap: theme.spacing(1),
    width: "100%",
    [theme.breakpoints.down("sm")]: {
      ...CompactDialogActions.panelStyles(theme),
      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
      gridTemplateAreas: $hasCall
        ? '"call primary" "management management"'
        : '"primary primary" "management management"',
      rowGap: 6,
      columnGap: theme.spacing(1),
    },
  })
);

export const ActionsGroup = styled(Box)<{ $area: "call" | "primary" | "management" }>(
  ({ theme, $area }) => ({
    gridArea: $area,
    display: "flex",
    flexDirection: "column",
    gap: theme.spacing(1),
    alignSelf: $area === "primary" ? "center" : "stretch",
    [theme.breakpoints.down("sm")]: {
      ...CompactDialogActions.rowStyles(theme, $area === "management"),
      flexDirection: "row",
      alignSelf: "stretch",
    },
  })
);

type StyledDialogProps = {
  $isMobile: boolean;
};

export const StyledDialog = styled(Dialog)<StyledDialogProps>(({ theme, $isMobile }) => ({
  "& .MuiDialog-paper": {
    borderRadius: $isMobile ? 0 : theme.spacing(2),
    maxHeight: $isMobile ? "100vh" : "90vh",
    ...($isMobile && { overscrollBehaviorY: "contain" }),
  },
  // На macOS системные скроллбары скрыты — без явного фолбэка пользователь
  // не понимает, что контент диалога можно прокручивать.
  "& .MuiDialogContent-root": {
    scrollbarWidth: "thin",
    scrollbarColor: `${theme.palette.action.active} transparent`,
    "&::-webkit-scrollbar": {
      width: 8,
    },
    "&::-webkit-scrollbar-thumb": {
      backgroundColor: theme.palette.action.active,
      borderRadius: 4,
    },
    "&::-webkit-scrollbar-track": {
      backgroundColor: "transparent",
    },
  },
}));
