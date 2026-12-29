import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { freshTokenTotal, type TaskSummary } from "@trace/core/browser";
import { ReEnterButton } from "./ReEnterButton.tsx";
import { ArchiveSuggestionChip } from "./ArchiveSuggestion.tsx";
import {
  ArchiveIcon,
  PinIcon,
  SuccessCheckIcon,
  UnarchiveIcon,
  UnpinIcon,
} from "./icons.tsx";
import "./TaskRow.css";
import { motionMs, useExit } from "../lib/motion.ts";
import { useDesktopRail } from "../lib/use-desktop-rail.ts";
import { cn } from "../lib/utils.ts";
import {
  formatExactTime,
  formatLaneTime,
  formatLaneTokens,
  formatTokenBreakdown,
  isMillionTokens,
  truncateId,
} from "../format.ts";

// Archive interaction timing. ARCHIVE_EXIT_MS must stay in sync with
// `--row-collapse-dur` in index.css: the archive is only committed (and the
// row only leaves the list) once the collapse has fully closed the gap.
export const ARCHIVE_SETTLE_MS = 2200;
export const ARCHIVE_EXIT_MS = 350;
export const ARCHIVE_SUCCESS_HOLD_MS = ARCHIVE_SETTLE_MS - ARCHIVE_EXIT_MS;

export function TaskRow({
  current,
  ...props
}: Parameters<typeof DesktopTaskRow>[0] & {
  /** It is the task already open behind the list. */
  current?: boolean;
}) {
  return useDesktopRail() ? (
    <DesktopTaskRow {...props} />
  ) : (
    <PhoneTaskRow {...props} current={current} />
  );
}

/**
 * A phone has no hover to tuck actions behind, so the row is only a way in;
 * pinning and archiving wait in the task's own menu.
 */
function PhoneTaskRow({
  task,
  linkToDetail = true,
  compact = false,
  showProject = true,
  showPinnedTag = false,
  current = false,
}: Pick<
  Parameters<typeof DesktopTaskRow>[0],
  "task" | "linkToDetail" | "compact" | "showProject" | "showPinnedTag"
> & { current?: boolean }) {
  const untitled = isUntitled(task.title);
  const title = untitled ? "Untitled task" : task.title;
  const shownAt = task.archivedAt ?? task.lastActivityAt;
  const subtitle = current
    ? "You’re here"
    : untitled
      ? null
      : rowSubtitle(task, compact);
  // Grouped by project, only the merged group leaves a row's project unsaid.
  const project = showPinnedTag && showProject ? task.projectSlug : null;
  const titleClass = cn(
    "line-clamp-3 wrap-anywhere no-underline",
    untitled && "font-normal text-text-muted italic",
  );
  return (
    <li
      className={cn(
        "task-row relative flex items-start gap-4 border-t border-line py-3",
        task.archivedAt !== null && "task-row-archived",
      )}
      data-shift-key={task.id}
      aria-current={current ? "page" : undefined}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
        <span
          className={cn(
            "text-[16px]/[22px]",
            current
              ? "font-semibold text-heading"
              : compact
                ? "text-secondary"
                : "font-medium text-text",
          )}
        >
          {linkToDetail ? (
            // The whole row is the target.
            <Link
              to={`/task/${encodeURIComponent(task.slug)}`}
              title={untitled ? undefined : task.title}
              className={cn(
                titleClass,
                "text-inherit after:absolute after:-inset-x-3 after:inset-y-0 after:rounded-sm focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent",
              )}
            >
              {title}
            </Link>
          ) : (
            <span className={titleClass}>{title}</span>
          )}
        </span>
        {subtitle ? (
          <span className="truncate text-[14px]/5 text-text-muted">
            {subtitle}
          </span>
        ) : null}
        {project || (showPinnedTag && task.pinnedAt !== null) ? (
          <span className="flex min-w-0 gap-2 font-mono text-[12px]/5 text-text-muted">
            {project ? <span className="truncate">{project}</span> : null}
            {showPinnedTag && task.pinnedAt !== null ? (
              <span className="shrink-0 text-highlight">pinned</span>
            ) : null}
          </span>
        ) : null}
      </div>
      <time
        dateTime={shownAt}
        title={`${task.archivedAt ? "Archived" : "Last active"} ${formatExactTime(shownAt)}`}
        className="shrink-0 font-mono text-[12px]/[22px] text-text-muted"
      >
        {formatLaneTime(shownAt)}
      </time>
    </li>
  );
}

function DesktopTaskRow({
  task,
  onArchive,
  onUnarchive,
  onPin,
  onUnpin,
  onDismissArchiveSuggestion,
  linkToDetail = true,
  compact = false,
  showProject = true,
  showPinnedTag = false,
}: {
  task: TaskSummary;
  onArchive?: (task: TaskSummary) => void | Promise<void>;
  onUnarchive?: (task: TaskSummary) => void | Promise<void>;
  onPin?: (task: TaskSummary) => void | Promise<void>;
  onUnpin?: (task: TaskSummary) => void | Promise<void>;
  onDismissArchiveSuggestion?: (task: TaskSummary) => void | Promise<void>;
  /** False where the data source exposes no task detail view to link into. */
  linkToDetail?: boolean;
  /** Tighter, slightly dimmer row for tasks untouched for over a week. */
  compact?: boolean;
  /** Whether to show the project lane; off where the group names the project. */
  showProject?: boolean;
  /** Tag pinned tasks inline, where no Pinned group already says so. */
  showPinnedTag?: boolean;
}) {
  const [isHovered, setIsHovered] = useState(false);
  const [archivePhase, setArchivePhase] = useState<
    "idle" | "success" | "removing"
  >("idle");
  const archiveExitTimer = useRef<number | null>(null);
  const archiveCommitTimer = useRef<number | null>(null);
  // Sends the change the row is still showing, before its time is up.
  const pendingCommit = useRef<(() => void) | null>(null);
  const untitled = isUntitled(task.title);
  const subtitle = rowSubtitle(task, compact);
  const archived = task.archivedAt !== null;
  const pinned = task.pinnedAt !== null;
  const suggestion = useExit(
    Boolean(
      task.archiveSuggested &&
      !archived &&
      onArchive &&
      onDismissArchiveSuggestion,
    ),
    "--dur-hover",
  );
  const freshTokens = freshTokenTotal(task.tokenTotals);
  // An archived row is about when it was put away, not when it was last touched.
  const shownAt = task.archivedAt ?? task.lastActivityAt;
  const laneTime = formatLaneTime(shownAt);
  const archiveLabel = `Archive ${untitled ? "untitled task" : task.title}`;
  const unarchiveLabel = `Unarchive ${untitled ? "untitled task" : task.title}`;
  const pinLabel = `Pin ${untitled ? "untitled task" : task.title}`;
  const unpinLabel = `Unpin ${untitled ? "untitled task" : task.title}`;
  const title = (
    <span
      className={cn(
        "task-row-title block truncate",
        // Leading follows the size: twMerge drops one that precedes it.
        compact
          ? "text-row-compact leading-5"
          : "text-row-title font-medium leading-5",
        compact ? "text-secondary" : "text-text",
        untitled && "task-row-untitled text-text-muted font-normal italic",
      )}
      title={untitled ? undefined : task.title}
    >
      {untitled ? "Untitled task" : task.title}
    </span>
  );

  useEffect(() => {
    // Leaving cuts the wait short, not the change.
    const commitNow = () => pendingCommit.current?.();
    window.addEventListener("pagehide", commitNow);
    return () => {
      window.removeEventListener("pagehide", commitNow);
      commitNow();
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
    // Already sent: the refetch is about to take the row away.
    if (archiveCommitTimer.current === null) return;
    clearArchiveTimers();
    pendingCommit.current = null;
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

  function commitAfter(
    ms: number,
    action: (task: TaskSummary) => void | Promise<void>,
  ) {
    const commit = () => {
      clearArchiveTimers();
      pendingCommit.current = null;
      void Promise.resolve(action(task)).catch(() => setArchivePhase("idle"));
    };
    pendingCommit.current = commit;
    archiveCommitTimer.current = window.setTimeout(commit, ms);
  }

  function handleArchiveClick() {
    if (archivePhase !== "idle") {
      cancelPendingArchive();
      return;
    }
    if (!onArchive) return;

    setArchivePhase("success");
    archiveExitTimer.current = window.setTimeout(() => {
      archiveExitTimer.current = null;
      setArchivePhase("removing");
    }, ARCHIVE_SUCCESS_HOLD_MS);
    commitAfter(ARCHIVE_SETTLE_MS, onArchive);
  }

  /** Leaves like an archived row does, without the wait: there is less to regret. */
  function handleUnarchiveClick() {
    if (archivePhase !== "idle") {
      cancelPendingArchive();
      return;
    }
    if (!onUnarchive) return;

    const exitMs = motionMs("--row-collapse-dur");
    if (exitMs === 0) {
      runRowAction(onUnarchive, task);
      return;
    }
    setArchivePhase("removing");
    commitAfter(exitMs, onUnarchive);
  }

  return (
    <li
      className={cn(
        "task-row t-row-collapse -mx-3 rounded-sm hover:bg-panel has-[:focus-visible]:bg-panel",
        archived && "task-row-archived",
        archivePhase === "removing" && "is-collapsed",
      )}
      data-shift-key={task.id}
      data-archive-phase={archivePhase}
      aria-hidden={archivePhase === "removing" || undefined}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div className="t-row-collapse-inner">
        <div className="task-row-body relative px-3">
          {/* The rule sits inside the row's padding so it lines up with the
              text while the hover surface bleeds past it. */}
          <div
            className={cn(
              "flex items-start gap-x-5 border-t max-sm:flex-wrap",
              compact
                ? "border-row-rule-quiet py-2"
                : "border-row-rule py-[11px]",
            )}
          >
            <div
              className={cn(
                "flex min-w-0 flex-1 flex-col",
                compact ? "gap-px" : "gap-[3px]",
              )}
            >
              <div className="task-row-heading flex min-w-0 items-baseline gap-chip-gap">
                {linkToDetail ? (
                  <Link
                    to={`/task/${encodeURIComponent(task.slug)}`}
                    className="min-w-0 no-underline hover:underline underline-offset-2"
                  >
                    {title}
                  </Link>
                ) : (
                  <span className="min-w-0">{title}</span>
                )}
                {showPinnedTag && pinned && !archived ? (
                  <span className="task-row-pinned-tag flex-shrink-0 font-mono text-meta leading-5 text-highlight">
                    pinned
                  </span>
                ) : null}
                {suggestion.mounted ? (
                  <ArchiveSuggestionChip
                    leaving={suggestion.closing || archivePhase !== "idle"}
                    taskLabel={untitled ? "untitled task" : task.title}
                    onArchive={handleArchiveClick}
                    onDismiss={() =>
                      runRowAction(onDismissArchiveSuggestion, task)
                    }
                  />
                ) : null}
              </div>
              {!untitled && subtitle ? (
                <p
                  className={cn(
                    "task-row-description m-0 truncate text-subtle",
                    compact
                      ? "text-lane leading-4"
                      : "text-caption leading-[18px]",
                  )}
                  title={subtitle}
                >
                  {subtitle}
                </p>
              ) : null}
            </div>

            {/* Fixed-width lanes, so columns hold across rows. On phones the
                project drops to its own line to leave the title room. */}
            {showProject ? (
              <span
                className={cn(
                  "task-row-project w-lane-project flex-shrink-0 truncate font-mono text-lane leading-5 max-sm:order-last max-sm:w-full",
                  compact ? "text-text-muted" : "text-secondary",
                )}
                title={task.projectSlug}
              >
                {task.projectSlug}
              </span>
            ) : null}
            <div
              className={cn(
                "task-row-meta flex flex-shrink-0 gap-5 font-mono text-meta leading-5 tabular-nums whitespace-nowrap text-right",
                (isHovered || archivePhase !== "idle") &&
                  "opacity-0 pointer-events-none",
              )}
            >
              <span
                className={cn(
                  "task-row-tokens w-lane-tokens",
                  freshTokens <= 0
                    ? "text-border-strong"
                    : isMillionTokens(freshTokens)
                      ? "text-text"
                      : "text-subtle",
                )}
                title={formatTokenBreakdown(task.tokenTotals)}
              >
                {formatLaneTokens(freshTokens)}
              </span>
              <time
                dateTime={shownAt}
                className={cn(
                  "task-row-time w-lane-time",
                  laneTime === "now"
                    ? "text-highlight"
                    : compact
                      ? "text-subtle"
                      : "text-text-muted",
                )}
                title={`${archived ? "Archived" : "Last active"} ${formatExactTime(shownAt)}`}
              >
                {laneTime}
              </time>
            </div>
          </div>

          {/* Row actions (visible on hover) */}
          <div
            className={cn(
              "task-row-actions absolute top-1/2 right-3 -translate-y-1/2 inline-flex items-center gap-2 bg-panel pl-3",
              isHovered || archivePhase !== "idle"
                ? "opacity-100 pointer-events-auto"
                : "opacity-0 pointer-events-none",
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
                  "task-row-action t-control inline-flex items-center justify-center size-row-action p-0 rounded-lg border border-border bg-surface text-text-muted cursor-pointer hover:text-accent hover:border-border-strong",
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
                className="task-row-action task-row-undo t-control inline-flex items-center justify-center size-row-action p-0 rounded-lg border border-border bg-surface text-text-muted cursor-pointer hover:text-accent hover:border-border-strong"
                aria-label={unarchiveLabel}
                onClick={handleUnarchiveClick}
              >
                <UnarchiveIcon />
              </button>
            ) : onArchive ? (
              <button
                type="button"
                className={cn(
                  "task-row-action task-row-undo t-control inline-flex items-center justify-center size-row-action p-0 rounded-lg border border-border bg-surface text-text-muted cursor-pointer hover:text-accent hover:border-border-strong",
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

/**
 * What to do next says more than what the task is, once there is one. An older
 * row keeps only that, for coming back to; an archived one is done with it.
 */
function rowSubtitle(task: TaskSummary, compact: boolean) {
  const nextStep = task.nextStep?.trim();
  if (compact) return task.archivedAt === null ? nextStep : undefined;
  return nextStep || task.description;
}

function isUntitled(title: string): boolean {
  return title === "" || truncateId(title) !== title;
}
