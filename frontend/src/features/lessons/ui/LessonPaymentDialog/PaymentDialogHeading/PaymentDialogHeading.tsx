import { Close } from "@mui/icons-material";
import { DialogTitle, IconButton, Stack } from "@mui/material";

type Props = {
  titleId: string;
  title: string;
  canClose: boolean;
  saving: boolean;
  onClose: () => void;
};

export const PaymentDialogHeading = ({ titleId, title, canClose, saving, onClose }: Props) => (
  <DialogTitle component="div" id={`${titleId}-header`}>
    <Stack direction="row" alignItems="center" justifyContent="space-between">
      <span id={titleId} role="heading" aria-level={2}>
        {title}
      </span>
      {canClose && (
        <IconButton
          size="small"
          aria-label="Отменить запись поступления"
          onClick={onClose}
          disabled={saving}
        >
          <Close fontSize="small" />
        </IconButton>
      )}
    </Stack>
  </DialogTitle>
);
