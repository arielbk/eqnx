import type { ComponentPropsWithoutRef } from "react";
import { useExit } from "../../lib/motion.ts";
import { cn } from "../../lib/utils.ts";
import "./bridge.css";

/**
 * A block that comes and goes in the flow of the page, easing whatever is below
 * it out of the way and back. The children must still render while it closes.
 * `leaveOnly` is for blocks that load with the page and should just be there.
 */
export function Fold({
  open,
  leaveOnly = false,
  className,
  children,
  ...props
}: { open: boolean; leaveOnly?: boolean } & ComponentPropsWithoutRef<"div">) {
  const { mounted, closing } = useExit(open, "--dur-reveal-close");
  if (!mounted) return null;
  return (
    <div
      className={cn("t-fold", closing && "is-closing", className)}
      inert={closing}
      data-leave-only={leaveOnly || undefined}
      {...props}
    >
      <div className="t-fold-inner">{children}</div>
    </div>
  );
}
