import { Fragment, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { ChevronDown, PanelLeft, Search } from "lucide-react";
import type { TaskSummary } from "@trace/core/browser";
import { usePinTask, useUnpinTask } from "../lib/api.ts";
import { readPreference, savePreference } from "../lib/board-preferences.ts";
import { partitionPinned, visibleTasks } from "../lib/task-list.ts";
import { taskInitials } from "../lib/task-initials.ts";
import { useTraceDataSource } from "../lib/trace-data-source.ts";
import { AccountMenu } from "./AccountMenu.tsx";
import { LocalConnectionBadge } from "./LocalTraceConnection.tsx";
import { ThemeToggle } from "./ThemeToggle.tsx";
import { PinIcon, UnpinIcon } from "./icons.tsx";
import "./task-rail.css";

const panelKey = "eqnx.railOpen";
const recentLimit = 6;
// Hover intent: the rail is a strip at the window's edge that the pointer
// crosses on its way elsewhere, so a pass-through must not fling it open.
const peekDelayMs = 100;
const shortDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});

export function TaskRail({
  tasks,
  current,
}: {
  tasks: TaskSummary[];
  current?: TaskSummary;
}) {
  const { capabilities } = useTraceDataSource();
  const { pathname } = useLocation();
  const brand = useRef<HTMLAnchorElement>(null);
  const [fixed, setFixed] = useState(() => readPreference(panelKey) === "true");
  const [peeking, setPeeking] = useState(false);
  const mode = fixed ? "open" : peeking ? "peek" : "collapsed";
  const expanded = mode !== "collapsed";
  const pin = usePinTask();
  const unpin = useUnpinTask();
  const saving = pin.isPending || unpin.isPending;

  const active = visibleTasks(tasks);
  const { pinned, rest } = partitionPinned(active);
  // Keep the current row directly below the pins when the rail unfolds.
  const recent =
    current && !pinned.some((task) => task.id === current.id) ? [current] : [];
  if (expanded) {
    recent.push(
      ...rest
        .filter((task) => task.id !== current?.id)
        .slice(0, recentLimit - recent.length),
    );
  }

  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => cancelPeek(), []);

  function cancelPeek() {
    if (peekTimer.current) clearTimeout(peekTimer.current);
    peekTimer.current = null;
  }

  function closePeek() {
    cancelPeek();
    setPeeking(false);
  }

  function togglePanel() {
    if (fixed) brand.current?.focus();
    setFixed(!fixed);
    savePreference(panelKey, String(!fixed));
    closePeek();
  }

  function row(task: TaskSummary) {
    const isPinned = task.pinnedAt !== null;
    const mutation = isPinned ? unpin : pin;
    const action = `${isPinned ? "Unpin" : "Pin"} ${task.title}`;
    return (
      <div className="rail-row">
        <Link
          to={`/task/${encodeURIComponent(task.slug)}`}
          aria-current={task.id === current?.id ? "page" : undefined}
          aria-label={task.title}
          className="rail-task"
          title={task.title}
          onClick={closePeek}
        >
          {!fixed && (
            <span className="rail-initials">{taskInitials(task.title)}</span>
          )}
          {expanded && (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate">{task.title}</span>
                <span className="rail-next">
                  {task.nextStep?.trim() || task.description}
                </span>
              </span>
              <time dateTime={task.lastActivityAt}>
                {shortDate.format(new Date(task.lastActivityAt))}
              </time>
            </>
          )}
        </Link>
        {expanded && capabilities.taskMutations && !task.archivedAt && (
          <button
            type="button"
            className="rail-action"
            title={action}
            aria-label={action}
            aria-disabled={saving}
            onClick={() => {
              if (saving) return;
              pin.reset();
              unpin.reset();
              mutation.mutate(task.slug);
            }}
          >
            {isPinned ? <UnpinIcon size={14} /> : <PinIcon size={14} />}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="rail-slot" data-mode={mode}>
      <nav
        className="task-rail"
        aria-label="Task navigation"
        onMouseEnter={() => {
          cancelPeek();
          peekTimer.current = setTimeout(() => setPeeking(true), peekDelayMs);
        }}
        onMouseLeave={(event) => {
          if (!event.currentTarget.querySelector(":focus-visible")) closePeek();
        }}
        onFocus={(event) => {
          if (event.currentTarget.contains(event.target)) {
            cancelPeek();
            setPeeking(true);
          }
        }}
        onBlur={(event) => {
          if (
            !event.currentTarget.contains(event.relatedTarget) &&
            !event.currentTarget.matches(":hover")
          )
            closePeek();
        }}
        onKeyDown={(event) => {
          if (
            event.key === "Escape" &&
            mode === "peek" &&
            !event.defaultPrevented
          ) {
            brand.current?.focus();
            closePeek();
          }
        }}
      >
        <div className="rail-header">
          <Link
            ref={brand}
            className="rail-brand"
            to="/tasks"
            onClick={closePeek}
          >
            EQNX
          </Link>
          <div className="rail-controls">
            <Link
              to="/tasks#search"
              aria-label="Search tasks"
              title="Search tasks"
              onClick={closePeek}
            >
              <Search size={15} aria-hidden="true" />
            </Link>
            <button
              type="button"
              aria-label={fixed ? "Collapse sidebar" : "Keep sidebar open"}
              title={fixed ? "Collapse sidebar" : "Keep sidebar open"}
              onClick={togglePanel}
            >
              <PanelLeft size={15} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="rail-rows">
          {capabilities.taskDetails &&
            [...pinned, ...recent].map((task) => {
              const label =
                task === pinned[0]
                  ? "Pinned"
                  : task === recent[0]
                    ? "Recent"
                    : null;
              return (
                <Fragment key={task.id}>
                  {label && (
                    <h2 className="rail-label" aria-hidden={!expanded}>
                      {expanded && label}
                    </h2>
                  )}
                  {row(task)}
                </Fragment>
              );
            })}
        </div>

        {(pin.isError || unpin.isError) && expanded && (
          <p role="alert" className="px-5 py-2 text-warning">
            Couldn’t update pin. Try again.
          </p>
        )}
        <div className="rail-tools">
          {capabilities.account ? <AccountMenu /> : <LocalConnectionBadge />}
          <ThemeToggle />
        </div>
        {expanded && (
          <div className="rail-footer">
            <Link
              to="/tasks"
              aria-current={pathname === "/tasks" ? "page" : undefined}
              onClick={closePeek}
            >
              All projects <ChevronDown size={10} aria-hidden="true" />
            </Link>
            <Link
              to="/archived"
              aria-current={pathname === "/archived" ? "page" : undefined}
              onClick={closePeek}
            >
              Archived{" "}
              <span className="font-mono">{tasks.length - active.length}</span>
            </Link>
          </div>
        )}
      </nav>
    </div>
  );
}
