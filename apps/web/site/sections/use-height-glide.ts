import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import {
  easeOut,
  layoutHeight,
  motionMs,
  prefersReducedMotion,
} from "../../src/lib/motion.ts";

/**
 * Glides a piece to its new height when `view` changes, where its height
 * follows what is inside. Pressed again halfway, it carries on from there.
 */
export function useHeightGlide(
  ref: RefObject<HTMLElement | null>,
  view: string | undefined,
) {
  const height = useRef<number>(undefined);
  const running = useRef<Animation>(undefined);

  // Runs before the observer hears of the new view, so `height` is still what
  // was last on screen.
  useLayoutEffect(() => {
    const element = ref.current;
    const from = height.current;
    if (!element || from === undefined) return;
    running.current?.cancel();
    const to = layoutHeight(element);
    if (Math.abs(from - to) < 1 || prefersReducedMotion()) return;
    running.current = element.animate(
      [{ height: `${from}px` }, { height: `${to}px` }],
      { duration: motionMs("--dur-panel"), easing: easeOut() },
    );
  }, [ref, view]);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      height.current = layoutHeight(element);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
}
