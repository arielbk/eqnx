import { useEffect, useRef, type MouseEvent } from "react";

/**
 * Ticking a box rewrites the doc's HTML, and the focused box goes with it. This
 * puts focus on its replacement, so the keyboard can carry on down the list.
 */
export function useCheckboxFocus(pane: { current: HTMLElement | null }) {
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  return (event: MouseEvent) => {
    stop.current?.();
    const box = event.target;
    if (!(box instanceof HTMLInputElement) || box !== document.activeElement)
      return;
    const again = `[data-checkbox-index="${box.dataset.checkboxIndex}"]`;
    const observer = new MutationObserver(() => {
      // Lost focus lands on the body, or on the drawer when one holds it.
      if (!document.activeElement?.contains(pane.current)) return;
      pane.current
        ?.querySelector<HTMLElement>(again)
        ?.focus({ preventScroll: true });
    });
    observer.observe(pane.current!, { childList: true, subtree: true });
    // The write and the refetch after it each replace the HTML.
    const timer = window.setTimeout(() => stop.current?.(), 500);
    stop.current = () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  };
}
