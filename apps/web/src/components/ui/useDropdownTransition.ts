import { useState } from "react";
import { useExit } from "../../lib/motion.ts";

/**
 * Drives the board's shared `.t-dropdown` open/close animation for a Radix
 * popover.
 *
 * Opening needs no orchestration: the content mounts straight into the open
 * state and the stylesheet's `@starting-style` block animates it in. Closing is
 * the part React fights us on: Radix unmounts immediately, so the content is
 * force-mounted, flipped to `.is-closing`, and held for `--dropdown-close-dur`.
 */
export function useDropdownTransition() {
  const [open, onOpenChange] = useState(false);
  const { mounted, closing } = useExit(open, "--dropdown-close-dur");
  return {
    open,
    isClosing: closing,
    /** Pass to `Popover.Root`; keep the content mounted while `mounted`. */
    onOpenChange,
    mounted,
  };
}
