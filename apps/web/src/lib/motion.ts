import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

/**
 * A duration token from index.css, in milliseconds. Production CSS is minified
 * and may rewrite `150ms` as `.15s`, so the unit matters. Zero where there is no
 * stylesheet, as in tests: nothing animates there, so nothing should wait.
 */
export function motionMs(token: `--${string}`): number {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(token)
    .trim();
  const amount = parseFloat(value) || 0;
  return value.endsWith("ms") ? amount : amount * 1000;
}

/**
 * Keeps something mounted while it animates out. `closing` drives the exit
 * styles for as long as the duration token says. Reopening halfway cancels the
 * exit, and CSS transitions turn around from where they are.
 */
export function useExit(open: boolean, durationToken: `--${string}`) {
  const [held, setHeld] = useState(open);
  if (open && !held) setHeld(true);
  const closing = held && !open;

  useLayoutEffect(() => {
    if (!closing) return;
    const ms = motionMs(durationToken);
    if (ms === 0) {
      setHeld(false);
      return;
    }
    const timer = window.setTimeout(() => setHeld(false), ms);
    return () => window.clearTimeout(timer);
  }, [closing, durationToken]);

  return { mounted: open || held, closing };
}

/**
 * Slides an element from where it was to where a layout change put it. The
 * layout itself commits at once, so this is one transform rather than a width
 * animating frame by frame. `shiftKey` names the states that move it; other
 * renders and window resizes never animate.
 */
export function useSlideOnShift(
  ref: RefObject<HTMLElement | null>,
  shiftKey: string,
) {
  const restingLeft = useRef<number | null>(null);
  const animation = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) {
      restingLeft.current = null;
      return;
    }
    // Interrupted halfway, the next slide starts from what is on screen.
    const offset = currentOffset(element);
    animation.current?.cancel();
    const from = restingLeft.current;
    const left = element.getBoundingClientRect().left;
    restingLeft.current = left;
    if (from === null || typeof element.animate !== "function") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

    const distance = from + offset - left;
    if (Math.abs(distance) < 1) return;
    const styles = getComputedStyle(document.documentElement);
    animation.current = element.animate(
      [{ transform: `translateX(${distance}px)` }, { transform: "none" }],
      {
        duration: motionMs("--dur-panel"),
        easing: styles.getPropertyValue("--ease-out").trim() || "ease-out",
      },
    );
  }, [ref, shiftKey]);

  useEffect(() => {
    function onResize() {
      const element = ref.current;
      if (!element) return;
      restingLeft.current =
        element.getBoundingClientRect().left - currentOffset(element);
    }
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [ref]);
}

function currentOffset(element: HTMLElement): number {
  const { transform } = getComputedStyle(element);
  if (!transform || transform === "none") return 0;
  return new DOMMatrixReadOnly(transform).m41;
}
