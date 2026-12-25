import { freshTokenTotal, type TaskSummary } from "@trace/core/browser";
import { calendarDaysAgo } from "../format.ts";

export type TaskView = "recent" | "projects";

export type ProjectCount = {
  projectId: string;
  projectSlug: string;
  count: number;
};

type VisibilityOptions = {
  showArchived?: boolean;
};

export function visibleTasks(
  tasks: TaskSummary[],
  options: VisibilityOptions = {},
): TaskSummary[] {
  if (options.showArchived) return tasks;
  return tasks.filter((task) => task.archivedAt === null);
}

export function filterByProjectSlug(
  tasks: TaskSummary[],
  projectSlug: string | null,
): TaskSummary[] {
  if (!projectSlug) return tasks;
  return tasks.filter((task) => task.projectSlug === projectSlug);
}

export function getProjectCounts(tasks: TaskSummary[]): ProjectCount[] {
  const map = new Map<string, ProjectCount>();
  for (const task of tasks) {
    if (!task.projectSlug) continue;
    const existing = map.get(task.projectId);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(task.projectId, {
        projectId: task.projectId,
        projectSlug: task.projectSlug,
        count: 1,
      });
    }
  }
  return Array.from(map.values()).sort((a, b) =>
    a.projectSlug.localeCompare(b.projectSlug),
  );
}

export function byActivityDesc(a: TaskSummary, b: TaskSummary): number {
  return activityEpoch(b) - activityEpoch(a);
}

export function activityEpoch(task: TaskSummary): number {
  return new Date(task.lastActivityAt).getTime();
}

export function partitionPinned(tasks: TaskSummary[]): {
  pinned: TaskSummary[];
  rest: TaskSummary[];
} {
  const pinned: TaskSummary[] = [];
  const rest: TaskSummary[] = [];
  for (const task of tasks) {
    if (task.pinnedAt !== null && task.archivedAt === null) {
      pinned.push(task);
    } else {
      rest.push(task);
    }
  }
  pinned.sort(byActivityDesc);
  rest.sort(byActivityDesc);
  return { pinned, rest };
}

/**
 * The newest tasks, in order of activity. The open task keeps its place, so that
 * switching never moves the rows. Too old for the list, it takes the last row.
 */
export function recentTasks(
  sorted: TaskSummary[],
  currentId: string | undefined,
  limit: number,
): TaskSummary[] {
  const at = sorted.findIndex((task) => task.id === currentId);
  return at < limit
    ? sorted.slice(0, limit)
    : [...sorted.slice(0, limit - 1), sorted[at]!];
}

/** Touched within the past week: such tasks get full rows, older ones compact. */
export function isWithinWeek(task: TaskSummary, now: Date): boolean {
  return calendarDaysAgo(task.lastActivityAt, now) < 7;
}

export type RecencyGroup = {
  key: "pinned" | "today" | "week" | "earlier";
  label: string;
  tasks: TaskSummary[];
};

/** Pinned / Today / This week / Earlier, each by activity; empty groups dropped. */
export function groupByRecency(
  tasks: TaskSummary[],
  now: Date,
): RecencyGroup[] {
  const { pinned, rest } = partitionPinned(tasks);
  const groups: RecencyGroup[] = [
    { key: "pinned", label: "Pinned", tasks: pinned },
    { key: "today", label: "Today", tasks: [] },
    { key: "week", label: "This week", tasks: [] },
    { key: "earlier", label: "Earlier", tasks: [] },
  ];
  const [, today, week, earlier] = groups;
  for (const task of rest) {
    const group =
      calendarDaysAgo(task.lastActivityAt, now) === 0
        ? today
        : isWithinWeek(task, now)
          ? week
          : earlier;
    group?.tasks.push(task);
  }
  return groups.filter((group) => group.tasks.length > 0);
}

export type ProjectGroup = {
  key: string;
  /** Null for the merged group of projects that hold a single task each. */
  projectSlug: string | null;
  tasks: TaskSummary[];
  freshTokens: number;
};

/**
 * One group per project, most recently active first. Projects with a single
 * task merge into one trailing group; a lone such project has nothing to merge
 * with, so it stays an ordinary group.
 */
export function groupByProject(tasks: TaskSummary[]): ProjectGroup[] {
  const byProject = new Map<string, TaskSummary[]>();
  // Walking tasks newest-first leaves both the groups and their rows in order.
  for (const task of [...tasks].sort(byActivityDesc)) {
    const existing = byProject.get(task.projectId);
    if (existing) existing.push(task);
    else byProject.set(task.projectId, [task]);
  }

  const entries = [...byProject];
  const singles = entries.filter(([, group]) => group.length === 1);
  const merge = singles.length > 1;
  const groups = entries
    .filter(([, group]) => !merge || group.length > 1)
    .map(([projectId, group]) =>
      projectGroup(projectId, group[0]?.projectSlug ?? null, group),
    );
  if (merge) {
    groups.push(
      projectGroup(
        "one-task-projects",
        null,
        singles.flatMap(([, group]) => group),
      ),
    );
  }
  return groups;
}

function projectGroup(
  key: string,
  projectSlug: string | null,
  tasks: TaskSummary[],
): ProjectGroup {
  const freshTokens = tasks.reduce(
    (sum, task) => sum + freshTokenTotal(task.tokenTotals),
    0,
  );
  return { key, projectSlug, tasks, freshTokens };
}

export type ArchiveGroup = { key: string; label: string; tasks: TaskSummary[] };

const monthLabel = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
});

/** Archived tasks by the month they were archived, latest first. */
export function groupByArchivedMonth(tasks: TaskSummary[]): ArchiveGroup[] {
  const archived = tasks
    .flatMap((task) =>
      task.archivedAt ? [{ task, at: new Date(task.archivedAt) }] : [],
    )
    .sort((a, b) => b.at.getTime() - a.at.getTime());
  const groups = new Map<string, ArchiveGroup>();
  for (const { task, at } of archived) {
    const key = `${at.getFullYear()}-${at.getMonth()}`;
    const group = groups.get(key);
    if (group) group.tasks.push(task);
    else groups.set(key, { key, label: monthLabel.format(at), tasks: [task] });
  }
  return [...groups.values()];
}
