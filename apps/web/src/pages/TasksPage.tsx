import { useRef, useState, type ReactNode } from "react";
import {
  useArchiveTask,
  useDismissArchiveSuggestion,
  usePinTask,
  useTasks,
  useUnarchiveTask,
  useUnpinTask,
} from "../lib/api.ts";
import { Link, useSearchParams } from "react-router";
import type { TaskSummary } from "@trace/core/browser";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "cmdk";
import { AppHeader } from "../components/AppHeader.tsx";
import { ProjectMenu } from "../components/ProjectMenu.tsx";
import { FirstTask } from "../components/FirstTask.tsx";
import { TaskRow } from "../components/TaskRow.tsx";
import { CheckIcon } from "../components/icons.tsx";
import {
  SkeletonLine,
  SkeletonReveal,
  useSkeletonReveal,
} from "../components/SkeletonReveal.tsx";
import {
  Dropdown,
  DropdownContent,
  DropdownTrigger,
} from "../components/ui/Dropdown.tsx";
import { formatLaneTokens } from "../format.ts";
import { cn } from "../lib/utils.ts";
import { useRowShift } from "../lib/use-row-shift.ts";
import { useDesktopRail } from "../lib/use-desktop-rail.ts";
import { useTraceDataSource } from "../lib/trace-data-source.ts";
import {
  filterByProjectSlug,
  getProjectCounts,
  groupByArchivedMonth,
  groupByProject,
  groupByRecency,
  isWithinWeek,
  type ProjectCount,
  type TaskView,
  visibleTasks,
} from "../lib/task-list.ts";

export function TasksPage({ archived = false }: { archived?: boolean }) {
  const tasksQuery = useTasks();
  return <TasksView archived={archived} tasksQuery={tasksQuery} />;
}

export function TasksView({
  archived = false,
  tasksQuery,
}: {
  archived?: boolean;
  tasksQuery: ReturnType<typeof useTasks>;
}) {
  const source = useTraceDataSource();
  const readOnly = !source.capabilities.taskMutations;
  const desktop = useDesktopRail();
  const archiveMutation = useArchiveTask();
  const unarchiveMutation = useUnarchiveTask();
  const pinMutation = usePinTask();
  const unpinMutation = useUnpinTask();
  const dismissSuggestionMutation = useDismissArchiveSuggestion();
  const [query, setQuery] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedProjectSlug = searchParams.get("project");

  // Only the full directory has more than one project to group by.
  const canGroupByProject = !archived && !selectedProjectSlug;
  const view: TaskView =
    canGroupByProject && searchParams.get("view") === "projects"
      ? "projects"
      : "recent";

  function setParam(name: string, value: string | null) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) {
          next.set(name, value);
        } else {
          next.delete(name);
        }
        return next;
      },
      { replace: true },
    );
  }

  const reveal = useSkeletonReveal(!tasksQuery.isPending);
  const tasks = tasksQuery.data ?? [];
  const failed = tasksQuery.isError && !tasksQuery.data;
  const firstRun =
    reveal.showContent &&
    tasksQuery.isSuccess &&
    tasks.length === 0 &&
    !archived &&
    !selectedProjectSlug;
  const [sawFirstRun, setSawFirstRun] = useState(firstRun);
  if (firstRun && !sawFirstRun) setSawFirstRun(true);

  const openTasks = visibleTasks(tasks);
  const archivedTasks = tasks.filter((task) => task.archivedAt !== null);
  const projects = getProjectCounts(archived ? archivedTasks : openTasks);
  const openInScope = filterByProjectSlug(openTasks, selectedProjectSlug);
  const archivedInScope = filterByProjectSlug(
    archivedTasks,
    selectedProjectSlug,
  );
  const needle = archived ? query.trim().toLowerCase() : "";
  const scoped = archived ? archivedInScope : openInScope;
  const displayedTasks = needle
    ? scoped.filter((task) =>
        [task.title, task.projectSlug, task.description, task.nextStep].some(
          (field) => field?.toLowerCase().includes(needle),
        ),
      )
    : scoped;

  async function handleArchive(task: TaskSummary): Promise<void> {
    await archiveMutation.mutateAsync(task.slug);
  }
  async function handleUnarchive(task: TaskSummary): Promise<void> {
    await unarchiveMutation.mutateAsync(task.slug);
  }
  async function handlePin(task: TaskSummary): Promise<void> {
    await pinMutation.mutateAsync(task.slug);
  }
  async function handleUnpin(task: TaskSummary): Promise<void> {
    await unpinMutation.mutateAsync(task.slug);
  }
  async function handleDismissArchiveSuggestion(
    task: TaskSummary,
  ): Promise<void> {
    await dismissSuggestionMutation.mutateAsync(task.slug);
  }

  const header = (
    <AppHeader
      project={archived ? "archived" : undefined}
      bordered={false}
      aside={
        /* Phones only: desktops get TopBar, and the project menu sits beside
           the view toggle. */
        <ProjectFilter
          projects={projects}
          selectedProjectSlug={selectedProjectSlug}
          onProjectChange={(slug) => setParam("project", slug)}
        />
      }
    />
  );

  if (firstRun) {
    return (
      <main className="px-5 md:px-14">
        {header}
        <FirstTask />
      </main>
    );
  }

  const emptyBoard = tasksQuery.isSuccess && tasks.length === 0;

  return (
    <main className="mx-auto max-w-[972px] px-5 pb-16 md:px-14">
      {header}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 pt-5 md:pt-12">
        <div
          className={cn(
            "t-skel flex flex-wrap items-baseline gap-x-3.5",
            reveal.revealing && "is-revealed",
          )}
          style={reveal.style}
        >
          <h1 className="m-0 text-list-title leading-[38px] font-bold tracking-[-0.02em] text-heading wrap-anywhere">
            {selectedProjectSlug ?? (archived ? "Archived" : "Tasks")}
          </h1>
          {failed ? null : reveal.showContent ? (
            <p
              className="t-skel-content m-0 text-caption text-subtle"
              aria-live="polite"
            >
              <Summary
                archived={archived}
                view={view}
                shown={displayedTasks.length}
                open={openInScope.length}
                archivedCount={archivedInScope.length}
                projectCount={projects.length}
                search={
                  selectedProjectSlug
                    ? `?project=${encodeURIComponent(selectedProjectSlug)}`
                    : ""
                }
              />
            </p>
          ) : reveal.showSkeleton ? (
            <span className="t-skel-bar h-2.5 w-28" aria-hidden="true" />
          ) : null}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-3">
          {desktop && !emptyBoard && (
            <ProjectMenu
              tasks={openTasks}
              archivedCount={archivedTasks.length}
            />
          )}
          {archived ? (
            <input
              type="search"
              aria-label="Search archived tasks"
              placeholder="Search archived…"
              className="h-8 w-full min-w-0 rounded-md border border-border bg-panel px-3 text-caption placeholder:text-text-muted focus-visible:outline-highlight sm:w-56"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          ) : canGroupByProject ? (
            <ViewToggle
              view={view}
              onViewChange={(next) =>
                setParam("view", next === "projects" ? next : null)
              }
            />
          ) : null}
        </div>
      </div>
      {failed ? (
        <p role="alert" className="mt-6 text-text-muted text-caption">
          Couldn’t load tasks.{" "}
          <button
            type="button"
            className="cursor-pointer text-highlight"
            onClick={() => void tasksQuery.refetch()}
          >
            Try again
          </button>
        </p>
      ) : null}
      {!failed && (
        <SkeletonReveal state={reveal} skeleton={<TaskListSkeleton />}>
          <TaskList
            tasks={displayedTasks}
            view={archived ? "archived" : view}
            showProject={!selectedProjectSlug}
            onArchive={readOnly ? undefined : handleArchive}
            onUnarchive={readOnly ? undefined : handleUnarchive}
            onPin={readOnly ? undefined : handlePin}
            onUnpin={readOnly ? undefined : handleUnpin}
            onDismissArchiveSuggestion={
              readOnly || !source.capabilities.archiveSuggestions
                ? undefined
                : handleDismissArchiveSuggestion
            }
            readOnly={readOnly}
            linkToDetail={source.capabilities.taskDetails}
            className={sawFirstRun ? "first-task-enter" : undefined}
          />
        </SkeletonReveal>
      )}
    </main>
  );
}

function Summary({
  archived,
  view,
  shown,
  open,
  archivedCount,
  projectCount,
  search,
}: {
  archived: boolean;
  view: TaskView;
  shown: number;
  open: number;
  archivedCount: number;
  projectCount: number;
  /** Carries the project filter across to the other list. */
  search: string;
}) {
  const link =
    "text-inherit no-underline hover:text-heading hover:underline underline-offset-2";
  if (archived) {
    return (
      <>
        {shown} archived ·{" "}
        <Link className={link} to={`/tasks${search}`}>
          {open} open
        </Link>
      </>
    );
  }
  if (view === "projects") {
    return `${open} open across ${projectCount} ${projectCount === 1 ? "project" : "projects"}`;
  }
  return (
    <>
      {open} open
      {archivedCount > 0 && (
        <>
          {" · "}
          <Link className={link} to={`/archived${search}`}>
            {archivedCount} archived
          </Link>
        </>
      )}
    </>
  );
}

/** Rows the height of the real ones, fading out: how many are coming isn't known. */
const SKELETON_ROWS = [
  ["46%", "78%"],
  ["34%", "64%"],
  ["52%", "84%"],
  ["40%", "58%"],
  ["30%", "72%"],
  ["44%", "66%"],
] as const;

function TaskListSkeleton() {
  return (
    <div className="pt-9">
      <SkeletonLine line="h-4 mb-1.5" bar="h-2" width="52px" />
      <ul className="m-0 flex list-none flex-col p-0">
        {SKELETON_ROWS.map(([title, subtitle], i) => (
          <li
            key={i}
            className="task-row-skeleton flex items-start gap-5 border-t border-row-rule py-3 md:py-[11px]"
            style={{ opacity: 1 - i * 0.15 }}
          >
            <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
              <SkeletonLine line="h-[22px] md:h-5" bar="h-3" width={title} />
              <SkeletonLine line="h-5 md:h-[18px]" width={subtitle} />
              <SkeletonLine line="h-5 md:hidden" bar="h-2" width="96px" />
            </div>
            <div className="w-lane-project shrink-0 max-md:hidden">
              <SkeletonLine line="h-5" bar="h-2" width="60%" />
            </div>
            <div className="flex w-lane-tokens shrink-0 justify-end max-md:hidden">
              <SkeletonLine line="h-5" bar="h-2" width="28px" />
            </div>
            <div className="flex w-lane-time shrink-0 justify-end">
              <SkeletonLine line="h-[22px] md:h-5" bar="h-2" width="36px" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TaskList({
  tasks,
  view = "recent",
  showProject = true,
  onArchive,
  onUnarchive,
  onPin,
  onUnpin,
  onDismissArchiveSuggestion,
  readOnly = false,
  linkToDetail = true,
  currentId,
  className,
}: {
  tasks: TaskSummary[];
  view?: TaskView | "archived";
  /** Off when every task shares one project, so the lane would repeat it. */
  showProject?: boolean;
  onArchive?: (task: TaskSummary) => void | Promise<void>;
  onUnarchive?: (task: TaskSummary) => void | Promise<void>;
  onPin?: (task: TaskSummary) => void | Promise<void>;
  onUnpin?: (task: TaskSummary) => void | Promise<void>;
  onDismissArchiveSuggestion?: (task: TaskSummary) => void | Promise<void>;
  readOnly?: boolean;
  linkToDetail?: boolean;
  /** The task already open behind the list. */
  currentId?: string;
  className?: string;
}) {
  const now = new Date();
  const listRef = useRef<HTMLDivElement>(null);
  const shiftAfter = useRowShift(listRef, tasks);

  if (tasks.length === 0) {
    return (
      <p className="my-10 text-center text-text-muted text-sm">
        No tasks in this view.
      </p>
    );
  }

  function renderRow(
    task: TaskSummary,
    layout: { compact: boolean; showProject: boolean; showPinnedTag?: boolean },
  ) {
    return (
      <TaskRow
        key={task.id}
        task={task}
        onArchive={readOnly ? undefined : onArchive}
        onUnarchive={readOnly ? undefined : onUnarchive}
        onPin={readOnly ? undefined : shiftAfter(onPin)}
        onUnpin={readOnly ? undefined : shiftAfter(onUnpin)}
        onDismissArchiveSuggestion={
          readOnly ? undefined : onDismissArchiveSuggestion
        }
        linkToDetail={linkToDetail}
        current={task.id === currentId}
        {...layout}
      />
    );
  }

  if (view === "projects") {
    const groups = groupByProject(tasks).map((group) => {
      const merged = group.projectSlug === null;
      const count = group.tasks.length;
      const noun = merged ? "project" : "task";
      return (
        <section key={group.key} className="task-list-project task-group">
          <GroupHead groupKey={group.key}>
            <div className="flex items-baseline gap-5 pb-2">
              <div className="flex min-w-0 flex-1 items-baseline gap-2.5">
                <h2
                  className={cn(
                    "m-0 truncate text-row-compact font-semibold leading-5 text-heading",
                    !merged && "font-mono",
                  )}
                >
                  {merged
                    ? "One-task projects"
                    : group.projectSlug || "No project"}
                </h2>
                <span className="flex-shrink-0 text-lane text-subtle">
                  {count} {count === 1 ? noun : `${noun}s`}
                </span>
              </div>
              <span
                className="task-list-project-tokens max-md:hidden w-lane-tokens flex-shrink-0 text-right font-mono text-meta tabular-nums text-subtle"
                title="Total tokens (input + output)"
              >
                {formatLaneTokens(group.freshTokens)}
              </span>
              <span
                className="w-lane-time flex-shrink-0 max-md:hidden"
                aria-hidden="true"
              />
            </div>
          </GroupHead>
          <ul className="flex flex-col m-0 p-0 list-none">
            {group.tasks.map((task) =>
              renderRow(task, {
                compact: !isWithinWeek(task, now),
                showProject: merged,
                showPinnedTag: true,
              }),
            )}
          </ul>
        </section>
      );
    });
    return (
      <div ref={listRef} className={className}>
        {groups}
      </div>
    );
  }

  const groups =
    view === "archived"
      ? groupByArchivedMonth(tasks)
      : groupByRecency(tasks, now);
  return (
    <div ref={listRef} className={className}>
      {groups.map((group) => (
        <section
          key={group.key}
          className={`task-list-${group.key} task-group`}
        >
          <GroupHead groupKey={group.key}>
            <h2 className="m-0 pb-1.5 text-lane font-medium leading-4 text-subtle">
              {group.label}
            </h2>
          </GroupHead>
          <ul className="flex flex-col m-0 p-0 list-none">
            {group.tasks.map((task) =>
              renderRow(task, {
                compact: view === "archived" || group.key === "earlier",
                showProject,
              }),
            )}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Collapses along with the group's last row; see `.task-group` in TaskRow.css. */
function GroupHead({
  groupKey,
  children,
}: {
  groupKey: string;
  children: ReactNode;
}) {
  return (
    <div
      className="task-group-head t-row-collapse"
      data-shift-key={`group:${groupKey}`}
    >
      <div className="t-row-collapse-inner">
        <div className="pt-9">{children}</div>
      </div>
    </div>
  );
}

const VIEWS: { value: TaskView; label: string }[] = [
  { value: "recent", label: "By date" },
  { value: "projects", label: "By project" },
];

export function ViewToggle({
  view,
  onViewChange,
}: {
  view: TaskView;
  onViewChange: (view: TaskView) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Group tasks by"
      className="flex gap-0.5 rounded-md bg-segment-track p-[3px]"
    >
      {VIEWS.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          aria-pressed={view === value}
          onClick={() => onViewChange(value)}
          className={cn(
            "t-control rounded-sm border-0 px-3 py-[5px] text-caption leading-4 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
            view === value
              ? "bg-segment-active font-medium text-heading"
              : "bg-transparent text-text-muted hover:text-text",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function ChevronDownIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

export function ProjectFilter({
  projects,
  selectedProjectSlug,
  onProjectChange,
}: {
  projects: ProjectCount[];
  selectedProjectSlug: string | null;
  onProjectChange: (projectSlug: string | null) => void;
}) {
  const selectedLabel = selectedProjectSlug ?? "All projects";

  return (
    <Dropdown>
      <DropdownTrigger
        className="filter-bar-project-trigger inline-flex min-w-0 items-center gap-1.5 border-0 bg-transparent p-1 text-caption text-text-muted cursor-pointer hover:text-heading"
        aria-label={`Project filter: ${selectedLabel}`}
      >
        <span className="truncate">{selectedLabel}</span>
        <ChevronDownIcon />
      </DropdownTrigger>
      <DropdownContent
        align="end"
        className="filter-bar-project-popover w-56 p-1"
      >
        {({ close }) => (
          <Command>
            <CommandInput
              className="w-full h-8 px-2 text-sm bg-transparent border-none outline-none placeholder:text-text-muted"
              placeholder="Search projects..."
            />
            <CommandList className="max-h-48 overflow-y-auto">
              <CommandEmpty className="py-2 text-sm text-center text-text-muted">
                No projects found.
              </CommandEmpty>
              <CommandItem
                value="__all__"
                className={cn(
                  "filter-bar-all-projects flex items-center gap-2 px-2 py-1.5 text-sm rounded-sm cursor-pointer aria-selected:bg-chip-bg",
                  selectedProjectSlug === null && "bg-accent-soft text-accent",
                )}
                onSelect={() => {
                  onProjectChange(null);
                  close();
                }}
              >
                <span className="flex-1">All projects</span>
                {selectedProjectSlug === null && <CheckIcon />}
              </CommandItem>
              {projects.map((project) => (
                <CommandItem
                  key={project.projectId}
                  value={project.projectSlug}
                  className={cn(
                    "filter-bar-project-item flex items-center gap-2 px-2 py-1.5 text-sm rounded-sm cursor-pointer aria-selected:bg-chip-bg",
                    selectedProjectSlug === project.projectSlug &&
                      "bg-accent-soft text-accent",
                  )}
                  onSelect={() => {
                    onProjectChange(project.projectSlug);
                    close();
                  }}
                >
                  <span className="flex-1">{project.projectSlug}</span>
                  <span
                    className={cn(
                      "tabular-nums",
                      selectedProjectSlug === project.projectSlug
                        ? "text-accent"
                        : "text-text-muted",
                    )}
                  >
                    {project.count}
                  </span>
                  {selectedProjectSlug === project.projectSlug && <CheckIcon />}
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        )}
      </DropdownContent>
    </Dropdown>
  );
}
