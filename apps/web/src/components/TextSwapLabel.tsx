import { useEffect, useRef, useState } from "react";
import { motionMs } from "../lib/motion.ts";
import { cn } from "../lib/utils.ts";

/**
 * Animates a label between values with the shared `t-text-swap` transition:
 * the old value blurs/lifts out, the new value fades/drops in.
 *
 * `hold` is the label at rest. Its width stays reserved, so a shorter
 * confirmation does not shrink the button under the pointer.
 */
export function TextSwapLabel({
  value,
  hold,
  className,
}: {
  value: string;
  hold?: string;
  className?: string;
}) {
  const [displayValue, setDisplayValue] = useState(value);
  const [phase, setPhase] = useState<"idle" | "exit" | "enter">("idle");
  const labelRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (value === displayValue) {
      // Changed back before the old label had left: bring it back.
      setPhase((current) => (current === "exit" ? "idle" : current));
      return;
    }

    const timer = window.setTimeout(() => {
      setDisplayValue(value);
      setPhase("enter");
    }, motionMs("--text-swap-dur"));

    setPhase("exit");

    return () => window.clearTimeout(timer);
  }, [displayValue, value]);

  useEffect(() => {
    if (phase !== "enter") return;

    const label = labelRef.current;
    if (!label) {
      setPhase("idle");
      return;
    }

    void label.offsetHeight;
    const frame = window.requestAnimationFrame(() => setPhase("idle"));

    return () => window.cancelAnimationFrame(frame);
  }, [phase]);

  const label = (
    <span
      ref={labelRef}
      className={cn(
        "t-text-swap",
        phase === "exit" && "is-exit",
        phase === "enter" && "is-enter-start",
        className,
      )}
    >
      {displayValue}
    </span>
  );
  if (hold === undefined) return label;
  return (
    <span
      data-hold={hold}
      className="inline-grid justify-items-center after:invisible after:h-0 after:overflow-hidden after:content-[attr(data-hold)]"
    >
      {label}
    </span>
  );
}
