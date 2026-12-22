import { useEffect, useState } from "react";

const desktop = "(min-width: 768px)";
const wide = "(min-width: 1200px)";

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(
    () => globalThis.matchMedia?.(query).matches ?? false,
  );
  useEffect(() => {
    const media = globalThis.matchMedia?.(query);
    if (!media) return;
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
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
