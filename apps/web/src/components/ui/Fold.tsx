import type { ComponentPropsWithoutRef } from "react";
import { useExit } from "../../lib/motion.ts";
import { cn } from "../../lib/utils.ts";
import "./bridge.css";

/**
 * A block that comes and goes in the flow of the page, easing whatever is below
 * it out of the way and back. The children must still render while it closes.
 */
export function Fold({
  open,
  className,
  children,
  ...props
}: { open: boolean } & ComponentPropsWithoutRef<"div">) {
  const { mounted, closing } = useExit(open, "--dur-panel-close");
  if (!mounted) return null;
  return (
    <div className={cn("t-fold", closing && "is-closing", className)} {...props}>
      <div className="t-fold-inner">{children}</div>
    </div>
  );
}
