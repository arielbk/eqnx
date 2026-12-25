import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import type { ReactElement, ReactNode } from "react";

const OPEN_DELAY_MS = 200;

/**
 * The board's tooltip: a Radix tooltip in the board's own surface styling. Use
 * it instead of `title` for anything worth reading.
 *
 * The child is the trigger and must take a ref and props. Radix opens it on
 * hover and keyboard focus but not on touch, so it can only add detail, never
 * hold the one copy of something. Without a `label` the child renders alone.
 */
export function Tooltip({
  label,
  children,
}: {
  label: ReactNode;
  children: ReactElement;
}) {
  if (!label) return children;
  return (
    // A provider each, so a component can be used or tested on its own.
    <TooltipPrimitive.Provider delayDuration={OPEN_DELAY_MS}>
      <TooltipPrimitive.Root>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            sideOffset={6}
            collisionPadding={8}
            className="t-tooltip z-[65] max-w-[min(20rem,calc(100vw-1rem))] rounded-md border border-border-subtle bg-surface px-2.5 py-1.5 font-sans text-[12px]/4 text-text shadow-md"
          >
            {label}
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}
