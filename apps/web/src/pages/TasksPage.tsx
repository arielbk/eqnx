import { useEffect, useRef, useState } from "react";
import {
  useArchiveTask,
  useDismissArchiveSuggestion,
  usePinTask,
  useTasks,
  useUnarchiveTask,
  useUnpinTask,
} from "../lib/api.ts";
import { Link, useLocation, useSearchParams } from "react-router";
import type { TaskSummary } from "@trace/core/browser";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "cmdk";
import { AppHeader } from "../components/AppHeader.tsx";
import { FirstTask } from "../components/FirstTask.tsx";
import { TaskRow } from "../components/TaskRow.tsx";
import { CheckIcon } from "../components/icons.tsx";
import { LocalConnectionBadge } from "../components/LocalTraceConnection.tsx";
import {
  SkeletonReveal,
  useSkeletonReveal,
} from "../components/SkeletonReveal.tsx";
import {
  Dropdown,
  DropdownContent,
  DropdownTrigger,
} from "../components/ui/Dropdown.tsx";
import { Switch } from "../components/ui/Switch.tsx";
import { cn } from "../lib/utils.ts";
import { useTraceDataSource } from "../lib/trace-data-source.ts";
import {
  buildSubtitle,
  filterByProjectSlug,
  getProjectCounts,
  partitionPinned,
  type ProjectCount,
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
  const showAccount = source.capabilities.account;
  const archiveMutation = useArchiveTask();
  const unarchiveMutation = useUnarchiveTask();
  const pinMutation = usePinTask();
  const unpinMutation = useUnpinTask();
  const dismissSuggestionMutation = useDismissArchiveSuggestion();
  const [showArchived, setShowArchived] = useState(false);
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedProjectSlug = searchParams.get("project");

  function setSelectedProject(projectSlug: string | null) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (projectSlug) {
          next.set("project", projectSlug);
        } else {
          next.delete("project");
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
    !selectedProjectSlug &&
    location.hash !== "#search";

  useEffect(() => {
    if (location.hash === "#search" && reveal.showContent) {
      search.current?.focus();
    }
  }, [location, reveal.showContent]);

  const archivedTasks = tasks.filter((task) => task.archivedAt !== null);
  const projects = getProjectCounts(archived ? archivedTasks : tasks);
  const needle = query.trim().toLowerCase();
  const matchingTasks = filterByProjectSlug(
    archived ? archivedTasks : visibleTasks(tasks, { showArchived }),
    selectedProjectSlug,
  );
  const displayedTasks = needle
    ? matchingTasks.filter((task) =>
        [task.title, task.projectSlug, task.description, task.nextStep].some(
          (field) => field?.toLowerCase().includes(needle),
        ),
      )
    : matchingTasks;
  const archivedHidden =
    archived || showArchived || needle
      ? 0
      : filterByProjectSlug(archivedTasks, selectedProjectSlug).length;
  const crumb = selectedProjectSlug ?? (archived ? "archived" : "all projects");
  const subtitle = buildSubtitle(displayedTasks.length, archivedHidden);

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
      project={crumb}
      bordered={false}
      aside={showAccount ? undefined : <LocalConnectionBadge />}
      showAccount={showAccount}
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

  return (
    <main className="mx-auto max-w-[1380px] px-5 pb-16 md:px-14">
      {header}
      <div className="pt-5 pb-6 md:pt-12">
        <div className="flex items-center justify-between gap-3">
          <h1 className="m-0 text-page-title leading-[34px] font-bold tracking-[-0.02em] text-heading">
            {archived ? "Archived" : "All projects"}
          </h1>
          <Link
            className="text-caption text-highlight md:hidden"
            to={archived ? "/tasks" : "/archived"}
          >
            {archived ? "All projects" : "Archived"}
          </Link>
        </div>
        {failed ? null : reveal.showContent ? (
          <p
            className="mt-subtitle-top mb-0 text-text-muted text-caption"
            aria-live="polite"
          >
            {subtitle}
          </p>
        ) : (
          <span
            className="t-skel-bar mt-subtitle-top block h-3.5 w-44"
            aria-hidden="true"
          />
        )}
      </div>
      {failed ? (
        <p role="alert" className="text-text-muted text-caption">
          Couldn’t load tasks.{" "}
          <button
            type="button"
            className="cursor-pointer text-highlight"
            onClick={() => void tasksQuery.refetch()}
          >
            Try again
          </button>
        </p>
      ) : reveal.showContent ? (
        <FilterBar
          projects={projects}
          selectedProjectSlug={selectedProjectSlug}
          onProjectChange={setSelectedProject}
          showArchived={showArchived}
          onShowArchivedChange={setShowArchived}
          archived={archived}
          triggerCount={displayedTasks.length}
        >
          <input
            ref={search}
            id="search"
            type="search"
            aria-label="Search tasks"
            placeholder="Search tasks…"
            className="order-last h-9 w-full min-w-0 rounded-control border border-border bg-panel px-3 text-caption placeholder:text-text-muted focus-visible:outline-highlight lg:order-none lg:w-auto lg:flex-1"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </FilterBar>
      ) : (
        <div
          className="flex items-center gap-3 flex-wrap pb-3"
          aria-hidden="true"
        >
          <span className="t-skel-bar h-8 w-32 rounded-control" />
          <span className="t-skel-bar h-5 w-28 rounded-full ml-auto" />
        </div>
      )}
      {!failed && (
        <SkeletonReveal state={reveal} skeleton={<TaskListSkeleton />}>
          <TaskList
            tasks={displayedTasks}
            onArchive={readOnly ? undefined : handleArchive}
            onUnarchive={readOnly ? undefined : handleUnarchive}
            onPin={readOnly ? undefined : handlePin}
            onUnpin={readOnly ? undefined : handleUnpin}
            onDismissArchiveSuggestion={
              readOnly ? undefined : handleDismissArchiveSuggestion
            }
            readOnly={readOnly}
            linkToDetail={source.capabilities.taskDetails}
            hiddenArchivedCount={archivedHidden}
            collapseOnArchive={!showArchived}
          />
        </SkeletonReveal>
      )}
    </main>
  );
}

function TaskListSkeleton() {
  return (
    <ul className="flex flex-col pt-1 m-0 p-0 list-none">
      {Array.from({ length: 6 }, (_, i) => (
        <li
          key={i}
          className="task-row-skeleton flex items-center gap-row-gap px-3 -mx-3 py-row-y"
        >
          <div className="flex-1 min-w-0 flex flex-col gap-1.5">
            <span className="t-skel-bar h-4 w-56 max-w-full" />
            <span className="t-skel-bar h-3 w-32" />
          </div>
          <div className="flex w-row-meta flex-shrink-0 flex-col items-end gap-1.5">
            <span className="t-skel-bar h-3 w-16" />
            <span className="t-skel-bar h-3 w-12" />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function TaskList({
  tasks,
  onArchive,
  onUnarchive,
  onPin,
  onUnpin,
  onDismissArchiveSuggestion,
  readOnly = false,
  linkToDetail = true,
  hiddenArchivedCount = 0,
  collapseOnArchive = true,
}: {
  tasks: TaskSummary[];
  onArchive?: (task: TaskSummary) => void | Promise<void>;
  onUnarchive?: (task: TaskSummary) => void | Promise<void>;
  onPin?: (task: TaskSummary) => void | Promise<void>;
  onUnpin?: (task: TaskSummary) => void | Promise<void>;
  onDismissArchiveSuggestion?: (task: TaskSummary) => void | Promise<void>;
  readOnly?: boolean;
  linkToDetail?: boolean;
  hiddenArchivedCount?: number;
  /** False while archived tasks are shown, so archiving keeps the row. */
  collapseOnArchive?: boolean;
}) {
  const { pinned, rest } = partitionPinned(tasks);

  // Subtitle moved to the page title section; retain the prop so callers and
  // tests that pass hiddenArchivedCount keep working.
  void hiddenArchivedCount;

  if (tasks.length === 0) {
    return (
      <p className="my-10 text-center text-text-muted text-sm">
        No tasks in this view.
      </p>
    );
  }

  function renderRows(rows: TaskSummary[]) {
    return rows.map((task) => (
      <TaskRow
        key={task.id}
        task={task}
        onArchive={readOnly ? undefined : onArchive}
        onUnarchive={readOnly ? undefined : onUnarchive}
        onPin={readOnly ? undefined : onPin}
        onUnpin={readOnly ? undefined : onUnpin}
        onDismissArchiveSuggestion={
          readOnly ? undefined : onDismissArchiveSuggestion
        }
        linkToDetail={linkToDetail}
        collapseOnArchive={collapseOnArchive}
      />
    ));
  }

  if (pinned.length === 0) {
    return (
      <ul className="flex flex-col pt-1 m-0 p-0 list-none">
        {renderRows(rest)}
      </ul>
    );
  }

  return (
    <>
      <section className="task-list-pinned">
        <h2 className="task-list-pinned-heading mt-4 mb-0 text-[12px]/4 font-medium text-accent">
          Pinned
        </h2>
        <ul className="flex flex-col mt-2 mx-0 mb-0 p-0 list-none">
          {renderRows(pinned)}
        </ul>
      </section>
      {rest.length > 0 && (
        <section className="task-list-rest">
          <h2 className="task-list-rest-heading mt-5 mb-0 text-[12px]/4 font-medium text-accent">
            Recent
          </h2>
          <ul className="flex flex-col mt-2 mx-0 mb-0 p-0 list-none">
            {renderRows(rest)}
          </ul>
        </section>
      )}
    </>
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

function FolderIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="var(--color-text-muted)"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </svg>
  );
}

export function FilterBar({
  projects,
  selectedProjectSlug,
  onProjectChange,
  showArchived,
  onShowArchivedChange,
  triggerCount,
  archived = false,
  children,
}: {
  projects: ProjectCount[];
  selectedProjectSlug: string | null;
  onProjectChange: (projectSlug: string | null) => void;
  showArchived: boolean;
  onShowArchivedChange: (show: boolean) => void;
  triggerCount?: number;
  archived?: boolean;
  children?: React.ReactNode;
}) {
  const selectedLabel = selectedProjectSlug ?? "All projects";

  return (
    <div className="flex items-center gap-3 flex-wrap pb-3">
      <Dropdown>
        <DropdownTrigger
          className="filter-bar-project-trigger inline-flex max-w-full items-center gap-2 pl-3 pr-control-x py-filter-y rounded-control border border-border bg-surface text-text text-caption font-medium cursor-pointer hover:bg-chip-bg sm:max-w-[40%]"
          aria-label={`Project filter: ${selectedLabel}`}
        >
          <FolderIcon />
          <span className="truncate">{selectedLabel}</span>
          {typeof triggerCount === "number" && (
            <span className="font-mono text-meta text-text-muted tabular-nums">
              {triggerCount}
            </span>
          )}
          <ChevronDownIcon />
        </DropdownTrigger>
        <DropdownContent className="filter-bar-project-popover w-56 p-1">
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
                    selectedProjectSlug === null &&
                      "bg-accent-soft text-accent",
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
                    {selectedProjectSlug === project.projectSlug && (
                      <CheckIcon />
                    )}
                  </CommandItem>
                ))}
              </CommandList>
            </Command>
          )}
        </DropdownContent>
      </Dropdown>

      {children}
      {!archived && (
        <label
          htmlFor="show-archived-switch"
          className="ml-auto inline-flex items-center gap-chip-gap text-text-muted text-crumb font-medium cursor-pointer select-none"
        >
          <Switch
            id="show-archived-switch"
            checked={showArchived}
            onCheckedChange={onShowArchivedChange}
            className="filter-bar-archived-switch"
          />
          Show archived
        </label>
      )}
    </div>
  );
}
