import { useCallback, useLayoutEffect, useRef } from "react";

export const useDialogCloseFocus = (open: boolean) => {
  const isOpen = useRef(open);
  const restoreFocus = useRef(false);

  useLayoutEffect(() => {
    isOpen.current = open;
    if (!open) restoreFocus.current = false;
  }, [open]);

  return useCallback((button: HTMLButtonElement | null) => {
    if (!button) return;

    if (restoreFocus.current) {
      restoreFocus.current = false;
      button.focus({ preventScroll: true });
    }

    return () => {
      restoreFocus.current = isOpen.current && button.ownerDocument.activeElement === button;
    };
  }, []);
};
