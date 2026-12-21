import { useEffect, useRef } from "react";
import { Link } from "react-router";
import type { TaskSummary } from "@trace/core/browser";
import { formatLaneTime } from "../format.ts";
import { usePinTask, useUnpinTask } from "../lib/api.ts";
import { partitionPinned, visibleTasks } from "../lib/task-list.ts";
import { useTraceDataSource } from "../lib/trace-data-source.ts";
import { SIDEBAR_ID, type SidebarState } from "../lib/use-sidebar.ts";
import { PinIcon, UnpinIcon } from "./icons.tsx";
import "./sidebar.css";

const recentLimit = 6;

/** Radix renders menus in a portal; those clicks still belong to the sidebar. */
function inPopover(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest("[data-radix-popper-content-wrapper]") !== null
  );
}

/**
 * The desktop task switcher, shown beside a task. The task list has none: it
 * would only repeat the page. It is a plain list under the top bar, whose
 * button opens and closes it. On narrower windows it lies over the page
 * instead, and Escape, a click outside or choosing a task dismisses it.
 */
export function Sidebar({
  state,
  tasks,
  current,
}: {
  state: SidebarState;
  tasks: TaskSummary[];
  current?: TaskSummary;
}) {
  const { overlay, closeOverlay, buttonRef } = state;
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!overlay) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (inPopover(event.target)) return;
      closeOverlay(true);
    }
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      // The button toggles for itself; closing here would make it reopen.
      if (
        panel.current?.contains(target) ||
        buttonRef.current?.contains(target) ||
        inPopover(target)
      )
        return;
      closeOverlay(false);
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [overlay, closeOverlay, buttonRef]);

  const { capabilities } = useTraceDataSource();
  const pin = usePinTask();
  const unpin = useUnpinTask();
  const saving = pin.isPending || unpin.isPending;

  const active = visibleTasks(tasks);
  const { pinned, rest } = partitionPinned(active);
  // The task on screen leads the recent list, right below the pins.
  const recent =
    current && !pinned.some((task) => task.id === current.id) ? [current] : [];
  recent.push(
    ...rest
      .filter((task) => task.id !== current?.id)
      .slice(0, recentLimit - recent.length),
  );

  function row(task: TaskSummary) {
    const isPinned = task.pinnedAt !== null;
    const mutation = isPinned ? unpin : pin;
    const action = `${isPinned ? "Unpin" : "Pin"} ${task.title}`;
    const nextStep = task.nextStep?.trim();
    return (
      <div className="sidebar-row" key={task.id}>
        <Link
          to={`/task/${encodeURIComponent(task.slug)}`}
          aria-current={task.id === current?.id ? "page" : undefined}
          aria-label={task.title}
          className="sidebar-task"
          title={task.title}
          onClick={() => {
            if (overlay) closeOverlay(true);
          }}
        >
          <span className="sidebar-task-text">
            <span className="sidebar-title">{task.title}</span>
            {nextStep ? (
              <span className="sidebar-next">{nextStep}</span>
            ) : (
              // Every row keeps two lines so titles and dates line up.
              <span className="sidebar-next" data-empty="">
                {task.projectSlug} · no state yet
              </span>
            )}
          </span>
          <time dateTime={task.lastActivityAt}>
            {formatLaneTime(task.lastActivityAt)}
          </time>
        </Link>
        {capabilities.taskMutations && !task.archivedAt && (
          <button
            type="button"
            className="sidebar-row-action"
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
    <div className="sidebar-slot" data-overlay={overlay || undefined}>
      <nav
        ref={panel}
        id={SIDEBAR_ID}
        className="sidebar"
        aria-label="Task navigation"
      >
        <div className="sidebar-rows">
          {capabilities.taskDetails && (
            <>
              {pinned.length > 0 && (
                <>
                  <h2 className="sidebar-label">Pinned</h2>
                  {pinned.map(row)}
                </>
              )}
              {recent.length > 0 && (
                <>
                  <h2 className="sidebar-label">Recent</h2>
                  {recent.map(row)}
                </>
              )}
            </>
          )}
        </div>

        {(pin.isError || unpin.isError) && (
          <p role="alert" className="sidebar-alert">
            Couldn’t update pin. Try again.
          </p>
        )}
      </nav>
    </div>
  );
}
