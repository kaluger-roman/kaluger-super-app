import type { FC, ReactNode } from "react";

import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import { ClickAwayListener, Tooltip } from "@mui/material";
import type { TooltipProps } from "@mui/material";

import * as Styled from "./InfoTooltip.styled";
import { useTooltipTrigger } from "../../lib";

type InfoTooltipProps = {
  title: ReactNode;
  ariaLabel: string;
  placement?: TooltipProps["placement"];
};

export const InfoTooltip: FC<InfoTooltipProps> = ({ title, ariaLabel, placement = "top" }) => {
  const { isOpen, open, close, handleClick, handlePointerEnter, handlePointerLeave } =
    useTooltipTrigger();

  return (
    <ClickAwayListener onClickAway={close}>
      <Tooltip
        open={isOpen}
        title={title}
        arrow
        placement={placement}
        onClose={close}
        describeChild
        disableHoverListener
        disableFocusListener
        disableTouchListener
      >
        <Styled.Container
          aria-label={ariaLabel}
          onClick={handleClick}
          onPointerEnter={handlePointerEnter}
          onPointerLeave={handlePointerLeave}
          onFocus={open}
          onBlur={close}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") event.stopPropagation();
            if (event.key === "Escape") close();
          }}
        >
          <InfoOutlinedIcon fontSize="small" color="action" />
        </Styled.Container>
      </Tooltip>
    </ClickAwayListener>
  );
};
