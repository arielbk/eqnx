import { useId, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

// Shared "Smooth ease out" curve — the transitions.dev token also used by the
// doc viewer sheet, so panel-style reveals across the app feel of a piece.
const revealEase: [number, number, number, number] = [0.22, 1, 0.36, 1];

/** One list-style section of the task page: a quiet label over ruled rows. */
export function TaskSection({
  title,
  note,
  action,
  children,
}: {
  title: string;
  note?: ReactNode;
  action?: { label: string; expanded: boolean; onClick: () => void };
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="min-w-0">
      <header className="flex items-baseline justify-between gap-3 border-b border-line pb-1.5 text-[12px] leading-4">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3.5 gap-y-1">
          <h2
            id={headingId}
            className="m-0 text-[12px] font-medium leading-4 text-subtle"
          >
            {title}
          </h2>
          {note}
        </div>
        {action ? (
          <button
            type="button"
            aria-expanded={action.expanded}
            onClick={action.onClick}
            className="shrink-0 cursor-pointer rounded-sm text-text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight"
          >
            {action.label}
          </button>
        ) : null}
      </header>
      {children}
    </section>
  );
}

/** Slides detail open under the row that owns it. */
export function Reveal({
  open,
  children,
}: {
  open: boolean;
  children: ReactNode;
}) {
  const shouldReduceMotion = useReducedMotion();
  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div
          key="reveal"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={
            shouldReduceMotion
              ? { duration: 0 }
              : { duration: 0.24, ease: revealEase }
          }
          style={{ overflow: "hidden" }}
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
