import {
  AnimatePresence,
  m,
  useIsPresent,
  useReducedMotion,
} from "motion/react";
import type { ReactNode } from "react";

const TRAVEL = 16;

/**
 * One view taking another's place. The old one leaves the layout at once and
 * fades out where it was, while the new one is already coming in. Its parent
 * has to be positioned.
 */
export function Swap({
  view,
  from,
  children,
}: {
  /** Names what is shown. A new name is a new view. */
  view: string;
  /** The side a view slides in from. Without it, the view brings itself in. */
  from?: "left" | "right";
  children: ReactNode;
}) {
  const still = useReducedMotion();
  const x = still ? 0 : from === "left" ? -TRAVEL : TRAVEL;
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <m.div
        key={view}
        initial={from ? { opacity: 0, x } : false}
        animate={{
          opacity: 1,
          x: 0,
          transition: { duration: 0.28, delay: 0.06, ease: "easeOut" },
        }}
        exit={{
          opacity: 0,
          transition: { duration: 0.14, ease: "easeOut" },
        }}
      >
        <Leaving>{children}</Leaving>
      </m.div>
    </AnimatePresence>
  );
}

/** A view on its way out is only a picture: it takes no clicks and no focus. */
function Leaving({ children }: { children: ReactNode }) {
  return <div inert={!useIsPresent()}>{children}</div>;
}
