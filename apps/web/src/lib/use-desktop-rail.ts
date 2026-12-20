import { useEffect, useState } from "react";

const desktop = "(min-width: 768px)";

/** Mount a single set of account controls, even across a window resize. */
export function useDesktopRail(): boolean {
  const [visible, setVisible] = useState(
    () => globalThis.matchMedia?.(desktop).matches ?? false,
  );
  useEffect(() => {
    const media = globalThis.matchMedia?.(desktop);
    if (!media) return;
    const update = () => setVisible(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return visible;
}
