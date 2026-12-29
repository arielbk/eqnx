import type { MouseEvent, ReactNode } from "react";
import type { TaskTimeline } from "@trace/core/browser";
import { formatTimeAgo } from "../format.ts";
import { cn } from "../lib/utils.ts";
import { ClampedSection } from "./ClampedSection.tsx";
import { TOOL_LABELS } from "./ToolMark.tsx";

const HEADLINE =
  "state-inline m-0 font-semibold tracking-[-0.02em] text-heading wrap-anywhere";

/** A sentence reads well at headline size; a paragraph fills the screen. */
const headlineSize = (text: string) =>
  text.length > 140 ? "text-[20px]/[28px]" : "text-[26px]/[34px]";

const plainText = (html: string) => html.replace(/<[^>]+>/g, "").trim();

/**
 * A task on a phone, as where things stand: its state is the headline, with the
 * task's name above it, then what comes next.
 */
export function PhoneTask({
  timeline,
  now,
  menu,
  note,
  onDocLinkClick,
}: {
  timeline: TaskTimeline;
  now?: Date;
  /** The task's "…" menu. */
  menu?: ReactNode;
  /** Sits between the state and the next step. */
  note?: ReactNode;
  onDocLinkClick?: (event: MouseEvent<HTMLElement>) => void;
}) {
  const { task, state, stateUpdatedAt, stateAuthor } = timeline;
  const decisions = state?.decisions ?? [];
  const openQuestions = state?.openQuestions ?? [];
  const hasDetail =
    Boolean(state && state.currentState.length > 0) || decisions.length > 0;
  const nextStep = state?.nextStep;
  const savedFrom = stateAuthor
    ? TOOL_LABELS[stateAuthor.tool]
    : state?.changedBy?.label;

  return (
    <div className="flex flex-col gap-8" onClick={onDocLinkClick}>
      <section aria-label="Current state" className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          {state?.summary ? (
            <h1
              title={task.title}
              className="m-0 min-w-0 text-[15px]/[22px] font-medium text-secondary wrap-anywhere"
            >
              {task.title}
            </h1>
          ) : (
            <h1
              title={task.title}
              className={cn(HEADLINE, "min-w-0", headlineSize(task.title))}
            >
              {task.title}
            </h1>
          )}
          {menu && <div className="shrink-0">{menu}</div>}
        </div>
        {state?.summary && (
          <h2
            className={cn(HEADLINE, headlineSize(plainText(state.summary)))}
            dangerouslySetInnerHTML={{ __html: state.summary }}
          />
        )}
        {!state && task.description && (
          <p
            data-testid="task-description"
            className="m-0 text-[15px]/6 text-secondary"
          >
            {task.description}
          </p>
        )}
        <p
          data-testid="state-context"
          className="m-0 text-[13px]/5 text-subtle"
        >
          {task.archivedAt !== null && "Archived · "}
          {!state
            ? "No state yet. Your agent writes one when a session wraps up."
            : stateUpdatedAt
              ? `Saved ${savedFrom ? `from ${savedFrom} ` : ""}${formatTimeAgo(stateUpdatedAt, now)}`
              : null}
        </p>
        {state && hasDetail && (
          <ClampedSection maxHeight={168}>
            <div className="flex flex-col gap-4 text-[15px]/6 text-secondary">
              {state.currentState.length > 0 && (
                <div
                  className="left-off-prose"
                  dangerouslySetInnerHTML={{
                    __html: state.currentState.join("\n"),
                  }}
                />
              )}
              {decisions.length > 0 && (
                <div>
                  <h3 className="mb-1 font-semibold text-text">
                    Decisions made
                  </h3>
                  <ul className="list-disc space-y-1 pl-4 marker:text-subtle">
                    {decisions.map((entry, i) => (
                      <li
                        key={i}
                        className="state-inline"
                        dangerouslySetInnerHTML={{ __html: entry }}
                      />
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </ClampedSection>
        )}
      </section>
      {note}
      {nextStep && (
        <section aria-label="Next step" className="flex flex-col gap-2">
          <h2 className="m-0 text-[13px]/[18px] font-medium text-highlight">
            Next
          </h2>
          <div
            data-testid="state-next-step"
            className={cn(
              "left-off-prose min-w-0 font-medium text-text",
              plainText(nextStep).length > 180
                ? "text-[16px]/[25px]"
                : "text-[19px]/7 tracking-[-0.01em]",
            )}
            dangerouslySetInnerHTML={{ __html: nextStep }}
          />
        </section>
      )}
      {openQuestions.length > 0 && (
        <section aria-label="Open questions" className="flex flex-col gap-2">
          <h2 className="m-0 text-[13px]/[18px] font-medium text-subtle">
            Open questions
          </h2>
          <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[15px]/6 text-secondary">
            {openQuestions.map((entry, i) => (
              <li
                key={i}
                className="state-inline wrap-anywhere"
                dangerouslySetInnerHTML={{ __html: entry }}
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
