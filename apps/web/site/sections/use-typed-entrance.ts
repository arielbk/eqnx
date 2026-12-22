import { useCallback, useEffect, useState, type RefObject } from "react";
import { prefersReducedMotion } from "../../src/lib/motion.ts";

const START_DELAY = 400;
const LETTER = 30;
const WORD_GAP = 70;
const CARET_LINGERS = 1600;

/**
 * Types `text` once, when `ref` first scrolls in. Returns how many characters
 * show, or undefined when the text is simply there: in the prerendered page,
 * under reduced motion, and after the visitor steps in. The text is only
 * hidden while it is still at the edge of the screen, so it never blinks out.
 */
export function useTypedEntrance(
  text: string,
  ref: RefObject<HTMLElement | null>,
) {
  const [typed, setTyped] = useState<number>();
  const [over, setOver] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (over || !element || prefersReducedMotion()) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      // A jump down the page lands with the text already in view: leave it.
      if (entry.intersectionRect.height > 120) setOver(true);
      else setTyped(0);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [over, ref]);

  useEffect(() => {
    if (over || typed === undefined) return;
    const done = typed >= text.length;
    const delay = done
      ? CARET_LINGERS
      : typed === 0
        ? START_DELAY
        : text[typed - 1] === " "
          ? WORD_GAP
          : LETTER;
    const timer = window.setTimeout(
      () => (done ? setOver(true) : setTyped(typed + 1)),
      delay,
    );
    return () => window.clearTimeout(timer);
  }, [over, typed, text]);

  const skip = useCallback(() => setOver(true), []);
  return { typed: over ? undefined : typed, skip };
}
