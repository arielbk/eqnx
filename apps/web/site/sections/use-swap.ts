import { useEffect, useState, type RefObject } from "react";
import { motionMs } from "../../src/lib/motion.ts";

type Phase = "idle" | "exit" | "enter";

const PHASE_CLASS: Record<Phase, string> = {
  idle: "",
  exit: "is-exit",
  enter: "is-enter-start",
};

/**
 * The app's `TextSwapLabel` for text that is HTML: holds the old value while it
 * leaves, then brings the new one in. A change of mind halfway turns around,
 * since only transitions are involved.
 */
export function useSwap(value: string, ref: RefObject<HTMLElement | null>) {
  const [shown, setShown] = useState(value);
  const [phase, setPhase] = useState<Phase>("idle");

  useEffect(() => {
    if (value === shown) {
      setPhase((current) => (current === "exit" ? "idle" : current));
      return;
    }
    setPhase("exit");
    const timer = window.setTimeout(() => {
      setShown(value);
      setPhase("enter");
    }, motionMs("--text-swap-dur"));
    return () => window.clearTimeout(timer);
  }, [value, shown]);

  useEffect(() => {
    if (phase !== "enter") return;
    void ref.current?.offsetHeight;
    const frame = requestAnimationFrame(() => setPhase("idle"));
    return () => cancelAnimationFrame(frame);
  }, [phase, ref]);

  return { shown, className: `t-text-swap ${PHASE_CLASS[phase]}` };
}
