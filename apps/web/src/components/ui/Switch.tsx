import * as SwitchPrimitive from "@radix-ui/react-switch";
import type { ComponentProps } from "react";

/** An on/off setting that takes effect at once. */
export function Switch(
  props: Omit<ComponentProps<typeof SwitchPrimitive.Root>, "className">,
) {
  return (
    <SwitchPrimitive.Root
      {...props}
      className="inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-border-strong bg-segment-track p-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-wait data-[state=checked]:border-accent data-[state=checked]:bg-accent"
    >
      <SwitchPrimitive.Thumb className="block size-3.5 rounded-full bg-text-muted data-[state=checked]:translate-x-4 data-[state=checked]:bg-surface" />
    </SwitchPrimitive.Root>
  );
}
