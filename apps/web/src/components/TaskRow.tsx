import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { freshTokenTotal, type TaskSummary } from "@trace/core/browser";
import type { SessionTool } from "@trace/core/browser";
import { ReEnterButton } from "./ReEnterButton.tsx";
import { ArchiveSuggestionChip } from "./ArchiveSuggestion.tsx";
import {
  ArchiveIcon,
  PinIcon,
  SuccessCheckIcon,
  UnarchiveIcon,
  UnpinIcon,
} from "./icons.tsx";
import { taskInitials } from "../lib/task-initials.ts";
import { ToolMark, TOOL_LABELS } from "./ToolMark.tsx";
import "./TaskRow.css";
import { cn } from "../lib/utils.ts";
import {
  formatRelativeTime,
  formatTokenBreakdown,
  formatTokensCompact,
  truncateId,
} from "../format.ts";

// Archive interaction timing. ARCHIVE_EXIT_MS must stay in sync with
// `--row-collapse-dur` in index.css: the archive is only committed (and the
// row only leaves the list) once the collapse has fully closed the gap.
export const ARCHIVE_SETTLE_MS = 2200;
export const ARCHIVE_EXIT_MS = 350;
export const ARCHIVE_SUCCESS_HOLD_MS = ARCHIVE_SETTLE_MS - ARCHIVE_EXIT_MS;

export function TaskRow({
  task,
  onArchive,
  onUnarchive,
  onPin,
  onUnpin,
  onDismissArchiveSuggestion,
  linkToDetail = true,
  collapseOnArchive = true,
}: {
  task: TaskSummary;
  onArchive?: (task: TaskSummary) => void | Promise<void>;
  onUnarchive?: (task: TaskSummary) => void | Promise<void>;
  onPin?: (task: TaskSummary) => void | Promise<void>;
  onUnpin?: (task: TaskSummary) => void | Promise<void>;
  onDismissArchiveSuggestion?: (task: TaskSummary) => void | Promise<void>;
  /** False where the data source exposes no task detail view to link into. */
  linkToDetail?: boolean;
  /**
   * Whether archiving takes the row out of the list. False where archived
   * tasks stay visible ("Show archived"), so the row settles into its archived
   * look in place instead of collapsing away and springing back.
   */
  collapseOnArchive?: boolean;
}) {
  const [isHovered, setIsHovered] = useState(false);
  const [archivePhase, setArchivePhase] = useState<
    "idle" | "success" | "removing"
  >("idle");
  const archiveExitTimer = useRef<number | null>(null);
  const archiveCommitTimer = useRef<number | null>(null);
  const untitled = isUntitled(task.title);
  const archived = task.archivedAt !== null;
  const [prevArchived, setPrevArchived] = useState(archived);
  // Once the archive lands and the row is still mounted (archived rows shown),
  // drop the pending-archive phase so the row reads as a plain archived row.
  if (archived !== prevArchived) {
    setPrevArchived(archived);
    if (archived) setArchivePhase("idle");
  }
  const pinned = task.pinnedAt !== null;
  const projectName = task.projectSlug;
  const preview = task.nextStep?.trim() || task.description?.trim();
  const archiveLabel = `Archive ${untitled ? "untitled task" : task.title}`;
  const unarchiveLabel = `Unarchive ${untitled ? "untitled task" : task.title}`;
  const pinLabel = `Pin ${untitled ? "untitled task" : task.title}`;
  const unpinLabel = `Unpin ${untitled ? "untitled task" : task.title}`;
  const title = (
    <span
      className={cn(
        "task-row-title block text-row-title leading-5 font-medium overflow-hidden whitespace-nowrap text-ellipsis",
        archived ? "text-text-muted" : "text-text",
        untitled && "task-row-untitled text-text-muted font-normal italic",
      )}
    >
      {untitled ? "Untitled task" : task.title}
    </span>
  );

  useEffect(() => {
    return () => {
      if (archiveExitTimer.current !== null) {
        window.clearTimeout(archiveExitTimer.current);
      }
      if (archiveCommitTimer.current !== null) {
        window.clearTimeout(archiveCommitTimer.current);
      }
    };
  }, []);

  function clearArchiveTimers() {
    if (archiveExitTimer.current !== null) {
      window.clearTimeout(archiveExitTimer.current);
      archiveExitTimer.current = null;
    }
    if (archiveCommitTimer.current !== null) {
      window.clearTimeout(archiveCommitTimer.current);
      archiveCommitTimer.current = null;
    }
  }

  function cancelPendingArchive() {
    clearArchiveTimers();
    setArchivePhase("idle");
  }

  /**
   * A refused write (a hosted board reaching past the bridge's allowlist, most
   * of all) must leave the row as it was rather than surface as an unhandled
   * rejection; the mutation's own error state is the record of the failure.
   */
  function runRowAction(
    action: ((task: TaskSummary) => void | Promise<void>) | undefined,
    task: TaskSummary,
  ): void {
    if (!action) return;
    void Promise.resolve(action(task)).catch(() => {});
  }

  function handleArchiveClick() {
    if (archivePhase !== "idle") {
      cancelPendingArchive();
      return;
    }
    if (!onArchive) return;

    setArchivePhase("success");
    if (collapseOnArchive) {
      archiveExitTimer.current = window.setTimeout(() => {
        archiveExitTimer.current = null;
        setArchivePhase("removing");
      }, ARCHIVE_SUCCESS_HOLD_MS);
    }
    archiveCommitTimer.current = window.setTimeout(() => {
      archiveCommitTimer.current = null;
      void Promise.resolve(onArchive(task)).catch(() =>
        setArchivePhase("idle"),
      );
    }, ARCHIVE_SETTLE_MS);
  }

  return (
    <li
      className={cn(
        "task-row t-row-collapse -mx-3 rounded-sm hover:bg-panel focus-within:bg-panel",
        archived && "task-row-archived",
        archivePhase === "removing" && "is-collapsed",
      )}
      data-archive-phase={archivePhase}
      aria-hidden={archivePhase === "removing" || undefined}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div className="t-row-collapse-inner">
        <div className="task-row-body relative flex items-center gap-3 px-3 py-3">
          <span
            className="inline-flex size-7 shrink-0 items-center justify-center self-start rounded-sm bg-chip-bg text-meta font-semibold text-chip-text"
            aria-hidden="true"
          >
            {taskInitials(untitled ? "Untitled task" : task.title)}
          </span>
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-chip-gap gap-y-1">
              {linkToDetail ? (
                <Link
                  to={`/task/${encodeURIComponent(task.slug)}`}
                  className="min-w-0 no-underline hover:underline underline-offset-2"
                >
                  {title}
                </Link>
              ) : (
                title
              )}
              <span className="task-row-project max-w-full truncate font-mono text-meta text-secondary">
                {projectName}
              </span>
              {task.archiveSuggested &&
              !archived &&
              archivePhase === "idle" &&
              onArchive &&
              onDismissArchiveSuggestion ? (
                <ArchiveSuggestionChip
                  taskLabel={untitled ? "untitled task" : task.title}
                  onArchive={handleArchiveClick}
                  onDismiss={() =>
                    runRowAction(onDismissArchiveSuggestion, task)
                  }
                />
              ) : null}
              {archived && (
                <span className="archived-badge flex-shrink-0 font-mono text-badge font-bold uppercase px-1.5 py-px rounded text-text-muted border border-border whitespace-nowrap">
                  Archived
                </span>
              )}
            </div>
            {preview ? (
              <p className="task-row-description mt-[3px] line-clamp-2 wrap-anywhere text-caption leading-[18px] text-text-muted">
                {preview}
              </p>
            ) : null}
          </div>

          {/* Right: agent avatars + docs icon + token count + time */}
          <div
            className={cn(
              "task-row-meta t-text-swap flex w-[184px] flex-shrink-0 flex-col items-end gap-1",
              (isHovered || archivePhase !== "idle") &&
                "is-exit opacity-0 pointer-events-none",
            )}
          >
            <div className="flex w-full items-center justify-end gap-3 min-w-0">
              <AgentAvatars
                agentTools={task.agentTools}
                hasDocs={task.hasDocs}
              />
              <span
                className="font-mono text-meta text-text-muted tabular-nums whitespace-nowrap"
                title={formatTokenBreakdown(task.tokenTotals)}
              >
                {formatTokensCompact(freshTokenTotal(task.tokenTotals))}
              </span>
            </div>
            <span className="block w-full font-mono text-[12px] text-text-muted whitespace-nowrap text-right">
              {formatRelativeTime(task.lastActivityAt)}
            </span>
          </div>

          {/* Row actions (visible on hover) */}
          <div
            className={cn(
              "task-row-actions t-text-swap absolute top-1/2 right-3 -translate-y-1/2 inline-flex items-center gap-2",
              isHovered || archivePhase !== "idle"
                ? "opacity-100 pointer-events-auto"
                : "is-exit opacity-0 focus-within:opacity-100 pointer-events-none",
            )}
          >
            <ReEnterButton
              title={task.title}
              slug={task.slug}
              className="task-row-action"
            />
            {!archived && (pinned ? onUnpin : onPin) ? (
              <button
                type="button"
                className={cn(
                  "task-row-action inline-flex items-center justify-center size-row-action p-0 rounded-lg border border-border bg-surface text-text-muted cursor-pointer hover:text-accent hover:border-border-strong",
                  pinned && "text-accent",
                )}
                aria-label={pinned ? unpinLabel : pinLabel}
                onClick={() => runRowAction(pinned ? onUnpin : onPin, task)}
              >
                {pinned ? <UnpinIcon /> : <PinIcon />}
              </button>
            ) : null}
            {archived && onUnarchive ? (
              <button
                type="button"
                className="task-row-action inline-flex items-center justify-center size-row-action p-0 rounded-lg border border-border bg-surface text-text-muted cursor-pointer hover:text-accent hover:border-border-strong"
                aria-label={unarchiveLabel}
                onClick={() => runRowAction(onUnarchive, task)}
              >
                <UnarchiveIcon />
              </button>
            ) : onArchive ? (
              <button
                type="button"
                className={cn(
                  "task-row-action inline-flex items-center justify-center size-row-action p-0 rounded-lg border border-border bg-surface text-text-muted cursor-pointer hover:text-accent hover:border-border-strong transition-colors",
                  archivePhase !== "idle" &&
                    "text-accent border-border-strong bg-accent-soft",
                )}
                aria-label={
                  archivePhase !== "idle" ? unarchiveLabel : archiveLabel
                }
                onClick={handleArchiveClick}
              >
                <span
                  className="t-icon-swap inline-grid size-4 place-items-center"
                  data-state={archivePhase !== "idle" ? "b" : "a"}
                  aria-hidden="true"
                >
                  <span className="t-icon inline-flex" data-icon="a">
                    <ArchiveIcon />
                  </span>
                  <span className="t-icon inline-flex" data-icon="b">
                    <SuccessCheckIcon shown={archivePhase !== "idle"} />
                  </span>
                </span>
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </li>
  );
}

function AgentAvatars({
  agentTools,
  hasDocs,
}: {
  agentTools: SessionTool[];
  hasDocs: boolean;
}) {
  if (!agentTools.length && !hasDocs) return null;

  return (
    <span className="inline-flex items-center gap-1.5">
      {agentTools.map((tool) => (
        <span
          key={tool}
          className={`agent-avatar agent-avatar-${tool} inline-flex`}
          role="img"
          aria-label={TOOL_LABELS[tool]}
          title={TOOL_LABELS[tool]}
        >
          <ToolMark tool={tool} size={13} />
        </span>
      ))}
      {hasDocs && (
        <span
          className="docs-indicator inline-flex text-text-muted"
          role="img"
          aria-label="Documents"
          title="Documents"
        >
          <svg
            width="11"
            height="11"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <path d="M14 2v6h6" />
          </svg>
        </span>
      )}
    </span>
  );
}

function isUntitled(title: string): boolean {
  return title === "" || truncateId(title) !== title;
}
