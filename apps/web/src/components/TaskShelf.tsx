import { useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { Drawer } from "vaul";
import type { TaskSummary } from "@trace/core/browser";
import { ProjectFilter, TaskList } from "../pages/TasksPage.tsx";
import {
  filterByProjectSlug,
  getProjectCounts,
  visibleTasks,
} from "../lib/task-list.ts";
import { CloudFreshness } from "./CloudFreshness.tsx";

const SWIPE_PX = 16;

/** On a phone, the way from one task to the others: a shelf that slides up. */
export function TaskShelf({
  tasks,
  currentId,
}: {
  tasks: TaskSummary[];
  currentId?: string;
}) {
  const { pathname } = useLocation();
  // The sheet belongs to the page it was opened on, so choosing a task closes it.
  const [openAt, setOpenAt] = useState<string | null>(null);
  // For good: coming Back to that page finds it closed.
  if (openAt !== null && openAt !== pathname) setOpenAt(null);
  const [project, setProject] = useState<string | null>(null);
  const pressedAt = useRef<number | null>(null);

  const openTasks = visibleTasks(tasks);
  const archivedCount = tasks.length - openTasks.length;
  const projects = getProjectCounts(openTasks);
  const selected = projects.some((item) => item.projectSlug === project)
    ? project
    : null;
  const shown = filterByProjectSlug(openTasks, selected);

  return (
    <Drawer.Root
      open={openAt === pathname}
      onOpenChange={(open) => setOpenAt(open ? pathname : null)}
    >
      <Drawer.Trigger
        className="task-shelf"
        onClick={(event) => {
          // It only opens; the trigger's own toggle would undo a swipe.
          event.preventDefault();
          setOpenAt(pathname);
        }}
        onPointerDown={(event) => {
          pressedAt.current = event.clientY;
          event.currentTarget.setPointerCapture?.(event.pointerId);
        }}
        onPointerUp={(event) => {
          const from = pressedAt.current;
          pressedAt.current = null;
          if (from !== null && from - event.clientY > SWIPE_PX) {
            setOpenAt(pathname);
          }
        }}
      >
        <span className="task-shelf-handle" aria-hidden="true" />
        <span className="flex h-[46px] w-full items-center justify-between px-5">
          <span className="text-[15px]/5 font-medium text-text">All tasks</span>
          <span className="text-[13px]/5 text-text-muted">
            {openTasks.length} open
          </span>
        </span>
      </Drawer.Trigger>
      <Drawer.Portal>
        <Drawer.Overlay className="task-doc-drawer-overlay" />
        <Drawer.Content
          className="task-doc-drawer task-sheet"
          aria-describedby={undefined}
        >
          <Drawer.Handle className="task-doc-drawer-handle" />
          <div className="flex shrink-0 items-center justify-between gap-4 px-5 pt-1">
            <div className="flex shrink-0 items-baseline gap-3">
              <Drawer.Title className="m-0 text-[24px]/8 font-bold tracking-[-0.02em] text-heading">
                Tasks
              </Drawer.Title>
              <span className="text-[13px]/[18px] text-subtle">
                {shown.length} open
              </span>
            </div>
            <ProjectFilter
              projects={projects}
              selectedProjectSlug={selected}
              onProjectChange={setProject}
            />
          </div>
          <div
            className="task-sheet-list"
            onClick={(event) => {
              // The open task's own row leads nowhere new.
              if ((event.target as Element).closest("a")) setOpenAt(null);
            }}
          >
            <TaskList tasks={shown} currentId={currentId} readOnly />
            <div className="mt-8 flex items-center justify-between gap-4 text-text-muted">
              {archivedCount > 0 ? (
                <Link
                  to="/archived"
                  className="inline-flex min-h-11 items-center text-[13px]/5 no-underline hover:underline"
                >
                  {archivedCount} archived
                </Link>
              ) : (
                <span />
              )}
              <CloudFreshness />
            </div>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
