import { useCallback, useSyncExternalStore } from "react";

const desktop = "(min-width: 768px)";
const wide = "(min-width: 1200px)";

// Read during render, so that every component agrees on the breakpoint within
// one commit. Panels rely on it to tell a resize from a toggle.
function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = globalThis.matchMedia?.(query);
      media?.addEventListener("change", onChange);
      return () => media?.removeEventListener("change", onChange);
    },
    [query],
  );
  const read = () => globalThis.matchMedia?.(query).matches ?? false;
  return useSyncExternalStore(subscribe, read, read);
}

/** Mount a single set of account controls, even across a window resize. */
export function useDesktopRail(): boolean {
  return useMediaQuery(desktop);
}

/**
 * Wide enough to pin the sidebar beside the page. Narrower desktops still get
 * the sidebar, but only as a floating card over the content.
 */
export function useWideSidebar(): boolean {
  return useMediaQuery(wide);
}

export type DocLayout = "split" | "list" | "page";

/**
 * What sits beside an open doc: the task itself, the task's doc list, or
 * nothing. The doc is always the reading column.
 */
export function useDocLayout(): DocLayout {
  const split = useMediaQuery("(min-width: 1360px)");
  const list = useMediaQuery("(min-width: 1024px)");
  return split ? "split" : list ? "list" : "page";
}
