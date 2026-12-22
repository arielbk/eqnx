import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

/**
 * A duration token from index.css, in milliseconds. Production CSS is minified
 * and may rewrite `150ms` as `.15s`, so the unit matters. Zero where there is no
 * stylesheet, as in tests: nothing animates there, so nothing should wait.
 */
export function motionMs(
  token: `--${string}`,
  element: Element = document.documentElement,
): number {
  const value = getComputedStyle(element)
    .getPropertyValue(token)
    .trim();
  const amount = parseFloat(value) || 0;
  return value.endsWith("ms") ? amount : amount * 1000;
}

/** The shared curve, for animations that script starts. */
export function easeOut(): string {
  return (
    getComputedStyle(document.documentElement)
      .getPropertyValue("--ease-out")
      .trim() || "ease-out"
  );
}

export function prefersReducedMotion(): boolean {
  return (
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false
  );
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
 * The exit and entrance of a panel that is part of the page's layout. Only a
 * change of `open` animates. When `context` changes with it (another task,
 * another breakpoint) the page itself changed, so the panel is just there or
 * gone. The first render never animates either.
 */
export function usePanel(open: boolean, context: string) {
  const [seen, setSeen] = useState({ open, context, animated: false });
  if (seen.open !== open || seen.context !== context)
    setSeen({
      open,
      context,
      // An exit already under way finishes, whatever the page does next.
      animated:
        seen.open === open ? seen.animated : seen.context === context,
    });
  // The longest pace a panel can leave at; see usePanelPace.
  const { closing } = useExit(open, "--dur-panel");
  const leaving = closing && seen.animated;
  return {
    mounted: open || leaving,
    closing: leaving,
    entering: open && seen.animated,
  };
}

/**
 * One gesture can move several panels: opening a doc also sends the sidebar
 * away. They all take the pace of what the user did, opening or closing. Set
 * it as `--panel-dur` around them.
 */
export function usePanelPace(docOpen: boolean, sideOpen: boolean): string {
  const [seen, setSeen] = useState({ docOpen, sideOpen, opening: true });
  if (seen.docOpen !== docOpen)
    setSeen({ docOpen, sideOpen, opening: docOpen });
  else if (seen.sideOpen !== sideOpen)
    setSeen({ docOpen, sideOpen, opening: sideOpen });
  return seen.opening ? "var(--dur-panel)" : "var(--dur-panel-close)";
}

/**
 * Slides an element from where it was to where a layout change put it. The
 * layout itself commits at once, so this is one transform rather than a width
 * animating frame by frame. `shiftKey` names the states that move it; other
 * renders, window resizes and a new `context` (see `usePanel`) never animate.
 */
export function useSlideOnShift(
  ref: RefObject<HTMLElement | null>,
  shiftKey: string,
  context: string,
) {
  const last = useRef<{
    element: HTMLElement;
    left: number;
    shiftKey: string;
    context: string;
  } | null>(null);
  const animation = useRef<Animation | null>(null);

  // Every commit, so that the resting place is never out of date.
  useLayoutEffect(() => {
    const element = ref.current;
    const before = last.current;
    if (!element) {
      last.current = null;
      return;
    }
    const offset = currentOffset(element);
    const left = layoutLeft(element) - offset;
    last.current = { element, left, shiftKey, context };
    if (before?.element !== element || before.shiftKey === shiftKey) return;

    // Interrupted halfway, the next slide starts from what is on screen.
    const distance = before.left + offset - left;
    animation.current?.cancel();
    if (before.context !== context || Math.abs(distance) < 1) return;
    if (typeof element.animate !== "function") return;
    if (prefersReducedMotion()) return;

    animation.current = element.animate(
      [{ transform: `translateX(${distance}px)` }, { transform: "none" }],
      {
        duration: motionMs("--panel-dur", element) || motionMs("--dur-panel"),
        easing: easeOut(),
      },
    );
  });

  useEffect(() => {
    function onResize() {
      const element = ref.current;
      if (!element || !last.current) return;
      last.current.left = layoutLeft(element) - currentOffset(element);
    }
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [ref]);
}

/**
 * Page pixels per pixel of the element's own. Under CSS `zoom` (the product
 * page) a box is measured in the first and styled in the second.
 */
export const zoomOf = (element: Element): number => element.currentCSSZoom || 1;

function layoutLeft(element: HTMLElement): number {
  return element.getBoundingClientRect().left / zoomOf(element);
}

/** An element's height, in the pixels its styles are in. */
export const layoutHeight = (element: Element): number =>
  element.getBoundingClientRect().height / zoomOf(element);

function currentOffset(element: HTMLElement): number {
  const { transform } = getComputedStyle(element);
  if (!transform || transform === "none") return 0;
  return new DOMMatrixReadOnly(transform).m41;
}
