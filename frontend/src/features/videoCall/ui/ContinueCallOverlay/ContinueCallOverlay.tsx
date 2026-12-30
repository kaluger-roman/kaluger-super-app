import type { FC } from "react";

import { CONTINUE_CALL_LABEL } from "./ContinueCallOverlay.constants";
import * as Styled from "./ContinueCallOverlay.styled";

type ContinueCallOverlayProps = {
  onContinue: () => void;
  compact?: boolean;
};

// A tap on it neither shows the fullscreen controls nor counts towards a double tap.
export const ContinueCallOverlay: FC<ContinueCallOverlayProps> = ({
  onContinue,
  compact = false,
}) => {
  const label = compact ? "Продолжить звонок" : CONTINUE_CALL_LABEL;
  return (
    <Styled.Overlay
      $compact={compact}
      aria-label={label}
      title={compact ? label : undefined}
      onClick={onContinue}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <Styled.Pill $compact={compact}>
        <Styled.Icon $compact={compact} />
        <Styled.Label $compact={compact}>{label}</Styled.Label>
      </Styled.Pill>
    </Styled.Overlay>
  );
};
