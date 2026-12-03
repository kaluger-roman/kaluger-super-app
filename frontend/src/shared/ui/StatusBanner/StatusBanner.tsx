import { forwardRef } from "react";
import type { ReactNode } from "react";

import CloseIcon from "@mui/icons-material/Close";
import type { AlertProps } from "@mui/material";

import type { STATUS_BANNER_COLORS } from "./StatusBanner.constants";
import * as Styled from "./StatusBanner.styled";

type StatusBannerProps = Pick<AlertProps, "className" | "style"> & {
  tone: keyof typeof STATUS_BANNER_COLORS;
  icon: ReactNode;
  title: string;
  description: string;
  instruction?: string;
  role?: "alert" | "status";
  action?: { label: string; onClick: () => void; disabled?: boolean };
  dismiss?: { label: string; onClick: () => void };
};

export const StatusBanner = forwardRef<HTMLDivElement, StatusBannerProps>(
  ({ tone, icon, title, description, instruction, role, action, dismiss, ...rootProps }, ref) => (
    <Styled.Root
      {...rootProps}
      ref={ref}
      $tone={tone}
      severity={tone === "brand" ? "success" : tone}
      role={role}
      icon={icon}
      slotProps={{ icon: { "aria-hidden": true } }}
      action={
        dismiss && (
          <Styled.Dismiss aria-label={dismiss.label} disableFocusRipple onClick={dismiss.onClick}>
            <CloseIcon fontSize="small" />
          </Styled.Dismiss>
        )
      }
    >
      <Styled.Main>
        <Styled.Copy>
          <Styled.Title>{title}</Styled.Title>
          <Styled.Detail>{description}</Styled.Detail>
          {instruction && <Styled.Detail>{instruction}</Styled.Detail>}
        </Styled.Copy>
        {action && (
          <Styled.Action
            size="small"
            disableFocusRipple
            disabled={action.disabled}
            onClick={action.onClick}
          >
            {action.label}
          </Styled.Action>
        )}
      </Styled.Main>
    </Styled.Root>
  )
);

StatusBanner.displayName = "StatusBanner";
