import { useId, type ReactNode } from "react";
import { unfoldFade, useUnfold } from "../lib/use-unfold.ts";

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

const foldsAway = () => 0;

/** Unfolds detail under the control that owns it. */
export function Reveal({
  open,
  children,
}: {
  open: boolean;
  children: ReactNode;
}) {
  const { ref, shown, closing } = useUnfold<HTMLDivElement>(open, foldsAway);
  return (
    <div ref={ref}>
      {shown ? (
        <div inert={closing} className={unfoldFade(closing)}>
          {children}
        </div>
      ) : null}
    </div>
  );
}
