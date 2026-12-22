import { useLayoutEffect, useRef, useState } from "react";
import { easeOut, motionMs, prefersReducedMotion } from "./motion.ts";

/**
 * Unfolds an element in place, like a list growing or a row opening. The open
 * layout commits at once and only the element's height moves over it, so
 * whatever changed inside (wrapping, padding, new rows) is uncovered rather
 * than pushed around.
 *
 * Render the open layout while `shown`: it stays until the element has folded
 * again. `foldedHeight` reads the closed height out of that open layout; keep it
 * at module level.
 */
export function useUnfold<T extends HTMLElement>(
  open: boolean,
  foldedHeight: (element: T) => number,
) {
  const ref = useRef<T>(null);
  const [held, setHeld] = useState(open);
  if (open && !held) setHeld(true);
  const lastOpen = useRef(open);
  const animation = useRef<Animation | null>(null);
  const width = useRef(0);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const settle = () => settleUnfold(element, animation);
    if (lastOpen.current === open) {
      if (!held) settle();
      return;
    }
    lastOpen.current = open;

    // Turned around halfway, it starts from the height on screen.
    const from =
      open && !animation.current
        ? foldedHeight(element)
        : element.getBoundingClientRect().height;
    settle();
    const duration = motionMs(open ? "--dur-reveal" : "--dur-reveal-close");
    if (
      duration === 0 ||
      typeof element.animate !== "function" ||
      prefersReducedMotion()
    ) {
      if (!open) setHeld(false);
      return;
    }

    const to = open
      ? element.getBoundingClientRect().height
      : foldedHeight(element);
    element.style.overflowY = "clip";
    // Near the page's end the browser may hold on to what follows instead, and
    // carry the control that was just clicked away from the pointer.
    document.documentElement.style.overflowAnchor = "none";
    const next = element.animate(
      [{ height: `${from}px` }, { height: `${to}px` }],
      {
        duration,
        easing: easeOut(),
        // Folded, it holds until the closed layout has rendered.
        fill: "forwards",
      },
    );
    next.onfinish = () => (open ? settle() : setHeld(false));
    animation.current = next;
    width.current = element.offsetWidth;
  }, [open, held, foldedHeight]);

  // A doc opening beside it narrows the column, and the text wraps to another
  // height than the one it is heading for. Stop there instead of missing it.
  // Any commit can bring that, and clearing the animation keeps it from looping.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !animation.current) return;
    if (element.offsetWidth === width.current) return;
    settleUnfold(element, animation);
    if (!open) setHeld(false);
  });

  // Leaving the page halfway must not leave scroll anchoring off.
  useLayoutEffect(
    () => () => {
      if (animation.current) document.documentElement.style.overflowAnchor = "";
    },
    [],
  );

  const shown = open || held;
  return { ref, shown, closing: shown && !open };
}

function settleUnfold(
  element: HTMLElement,
  animation: { current: Animation | null },
) {
  animation.current?.cancel();
  animation.current = null;
  element.style.overflowY = "";
  document.documentElement.style.overflowAnchor = "";
}

/** The fade that goes with it, for what appears inside. */
export function unfoldFade(closing: boolean): string {
  return closing
    ? "opacity-0 transition-opacity duration-(--dur-reveal-close) ease-out"
    : "transition-opacity duration-(--dur-reveal) ease-out starting:opacity-0";
}

/**
 * For a ruled list that grows: its height without the rows marked `data-extra`.
 * The last row left has no rule under it.
 */
export function foldedListHeight(list: HTMLElement): number {
  const rows = [...list.children] as HTMLElement[];
  const first = rows.findIndex((row) => "extra" in row.dataset);
  const above = rows[first - 1];
  if (!above) return list.getBoundingClientRect().height;
  const { marginBottom, borderBottomWidth } = getComputedStyle(above);
  // A selected doc stays listed even below the fold.
  const keptBelow = rows
    .slice(first)
    .filter((row) => !("extra" in row.dataset))
    .reduce((sum, row) => sum + row.getBoundingClientRect().height, 0);
  const rule = "extra" in rows[rows.length - 1]!.dataset;
  return (
    above.getBoundingClientRect().bottom -
    list.getBoundingClientRect().top +
    parseFloat(marginBottom) +
    keptBelow -
    (rule ? parseFloat(borderBottomWidth) : 0)
  );
}
