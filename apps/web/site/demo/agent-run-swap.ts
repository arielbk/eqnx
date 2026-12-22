import { flushSync } from "react-dom";
import {
  easeOut,
  motionMs,
  prefersReducedMotion,
} from "../../src/lib/motion.ts";

const CARD = '[data-testid="state-card"]';
const SUMMARY = `${CARD} h2`;
const BULLETS = `${CARD} .left-off-prose li`;
const NEXT = `${CARD} [data-testid="state-next-step"]`;
/** What sits below the text that changes, and moves when its height does. */
const BELOW = `${CARD} > div:first-child > div:not(.left-off-prose), ${CARD} > div:last-child`;

const ENTER_MS = 320;
const TRAVEL = 6;
const BULLET_DELAYS = [60, 105, 140];
const NEXT_DELAY = 200;

const all = (root: Element, selector: string) =>
  Array.from(root.querySelectorAll<HTMLElement>(selector));

/** Layout pixels: a zoomed piece reports its box in the page's. */
const topOf = (element: HTMLElement) =>
  element.getBoundingClientRect().top / (element.currentCSSZoom || 1);

/**
 * Changes what the state card says: the old text leaves, `commit` runs, and the
 * new text arrives in reading order, with Next last. The timer decides when to
 * commit, not the animation, so a hidden tab gets there too. The returned
 * function commits right away if that has not happened yet.
 */
export function swapState(root: HTMLElement, commit: () => void): () => void {
  const still = prefersReducedMotion();
  const easing = easeOut();
  const leaveMs = motionMs("--text-swap-dur");
  const leaving = all(root, `${SUMMARY}, ${BULLETS}, ${NEXT}`).map((element) =>
    element.animate(
      {
        opacity: 0,
        transform: still ? "none" : `translateY(${-TRAVEL}px)`,
      },
      { duration: leaveMs, easing, fill: "forwards" },
    ),
  );

  let pending = true;
  function finish() {
    if (!pending) return;
    pending = false;
    window.clearTimeout(timer);
    const below = all(root, BELOW).map((element) => ({
      element,
      top: topOf(element),
    }));
    flushSync(commit);
    for (const animation of leaving) animation.cancel();

    const enter = (element: HTMLElement, delay: number) =>
      element.animate(
        {
          opacity: [0, 1],
          transform: still ? "none" : [`translateY(${TRAVEL}px)`, "none"],
        },
        {
          duration: ENTER_MS,
          delay: still ? 0 : delay,
          easing,
          fill: "backwards",
        },
      );
    if (!still)
      for (const { element, top } of below) {
        const distance = top - topOf(element);
        if (Math.abs(distance) >= 1)
          element.animate(
            { transform: [`translateY(${distance}px)`, "none"] },
            { duration: ENTER_MS, easing },
          );
      }
    for (const element of all(root, SUMMARY)) enter(element, 0);
    all(root, BULLETS).forEach((element, i) =>
      enter(element, BULLET_DELAYS[i] ?? BULLET_DELAYS.at(-1)!),
    );
    for (const element of all(root, NEXT)) enter(element, NEXT_DELAY);
  }
  const timer = window.setTimeout(finish, leaveMs);
  return finish;
}
