import { useEffect, useRef } from "react";

/**
 * For a button that swaps itself for a form. When the form closes, focus goes
 * back to the button, not to the top of the page. Put the ref on the button.
 */
export function useReturnFocus(open: boolean) {
  const button = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open) button.current?.focus();
    wasOpen.current = open;
  }, [open]);
  return button;
}
