import { describe, expect, test } from "vitest";
import type { TaskSummary, TokenTotals } from "@trace/core";
import {
  byActivityDesc,
  filterByProjectSlug,
  getProjectCounts,
  groupByArchivedMonth,
  groupByProject,
  groupByRecency,
  partitionPinned,
  recentTasks,
  visibleTasks,
} from "./task-list.ts";

function tokens(totalTokens: number): TokenTotals {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cacheCreationInputTokens: 0,
    cacheReadInputTokens: 0,
    totalTokens,
  };
}

function summary(
  overrides: Partial<TaskSummary> & Pick<TaskSummary, "id">,
): TaskSummary {
  return {
    slug: overrides.id,
    title: "Untitled",
    createdAt: "2020-01-01T00:00:00.000Z",
    projectRoot: "/work/trace-v2",
    projectId: "project-trace-v2",
    projectSlug: "trace-v2",
    archivedAt: null,
    pinnedAt: null,
    lastActivityAt: "2020-01-01T00:00:00.000Z",
    tokenTotals: tokens(0),
    agentTools: [],
    hasDocs: false,
    ...overrides,
  };
}

describe("visibleTasks", () => {
  test("hides archived tasks by default", () => {
    const tasks: TaskSummary[] = [
      summary({ id: "active", archivedAt: null }),
      summary({ id: "archived", archivedAt: "2026-06-01T00:00:00.000Z" }),
    ];
    expect(visibleTasks(tasks).map((t) => t.id)).toEqual(["active"]);
  });

  test("includes archived when showArchived is true", () => {
    const tasks: TaskSummary[] = [
      summary({ id: "active", archivedAt: null }),
      summary({ id: "archived", archivedAt: "2026-06-01T00:00:00.000Z" }),
    ];
    expect(
      visibleTasks(tasks, { showArchived: true }).map((t) => t.id),
    ).toEqual(["active", "archived"]);
  });

  test("returns empty array unchanged", () => {
    expect(visibleTasks([])).toEqual([]);
  });
});

describe("filterByProjectSlug", () => {
  test("returns all tasks when projectSlug is null", () => {
    const tasks = [
      summary({ id: "a", projectRoot: "/work/alpha" }),
      summary({ id: "b", projectRoot: "/work/beta" }),
    ];
    expect(filterByProjectSlug(tasks, null)).toEqual(tasks);
  });

  test("returns only tasks matching the given project slug", () => {
    const tasks = [
      summary({ id: "a", projectSlug: "alpha" }),
      summary({ id: "b", projectSlug: "beta" }),
      summary({ id: "c", projectSlug: "alpha" }),
    ];
    expect(filterByProjectSlug(tasks, "alpha").map((t) => t.id)).toEqual([
      "a",
      "c",
    ]);
  });

  test("returns empty array when no tasks match", () => {
    const tasks = [summary({ id: "a", projectSlug: "alpha" })];
    expect(filterByProjectSlug(tasks, "other")).toEqual([]);
  });

  test("matches one stable project slug across different checkout roots", () => {
    const tasks = [
      summary({
        id: "main",
        projectRoot: "/work/main",
        projectId: "project-alpha",
        projectSlug: "alpha",
      }),
      summary({
        id: "worktree",
        projectRoot: "/tmp/alpha-worktree",
        projectId: "project-alpha",
        projectSlug: "alpha",
      }),
      summary({
        id: "other",
        projectRoot: "/work/other",
        projectId: "project-beta",
        projectSlug: "beta",
      }),
    ];

    expect(filterByProjectSlug(tasks, "alpha").map((task) => task.id)).toEqual([
      "main",
      "worktree",
    ]);
  });
});

describe("getProjectCounts", () => {
  test("groups checkout roots by project ID and displays the persisted slug", () => {
    const tasks = [
      summary({
        id: "main",
        projectRoot: "/work/main",
        projectId: "project-alpha",
        projectSlug: "alpha-app",
      }),
      summary({
        id: "worktree",
        projectRoot: "/tmp/alpha-worktree",
        projectId: "project-alpha",
        projectSlug: "alpha-app",
      }),
    ];

    expect(getProjectCounts(tasks)).toEqual([
      { projectId: "project-alpha", projectSlug: "alpha-app", count: 2 },
    ]);
  });

  test("returns one entry per unique projectId", () => {
    const tasks = [
      summary({ id: "a", projectId: "project-alpha", projectSlug: "alpha" }),
      summary({ id: "b", projectId: "project-beta", projectSlug: "beta" }),
      summary({ id: "c", projectId: "project-alpha", projectSlug: "alpha" }),
    ];
    const counts = getProjectCounts(tasks);
    expect(counts).toHaveLength(2);
    expect(counts.map((project) => project.projectId).sort()).toEqual([
      "project-alpha",
      "project-beta",
    ]);
  });

  test("counts all tasks including archived", () => {
    const tasks = [
      summary({ id: "a", projectId: "project-alpha" }),
      summary({
        id: "b",
        projectId: "project-alpha",
        archivedAt: "2026-06-01T00:00:00.000Z",
      }),
      summary({ id: "c", projectId: "project-beta" }),
    ];
    const counts = getProjectCounts(tasks);
    const alpha = counts.find(
      (project) => project.projectId === "project-alpha",
    );
    expect(alpha?.count).toBe(2);
  });

  test("projectSlug is the persisted project slug", () => {
    const tasks = [
      summary({
        id: "a",
        projectRoot: "/work/renamed-checkout",
        projectSlug: "trace-v2",
      }),
    ];
    expect(getProjectCounts(tasks)[0]?.projectSlug).toBe("trace-v2");
  });

  test("results are sorted alphabetically by projectSlug", () => {
    const tasks = [
      summary({ id: "a", projectId: "project-zebra", projectSlug: "zebra" }),
      summary({ id: "b", projectId: "project-alpha", projectSlug: "alpha" }),
    ];
    const counts = getProjectCounts(tasks);
    expect(counts[0]?.projectSlug).toBe("alpha");
    expect(counts[1]?.projectSlug).toBe("zebra");
  });
});

describe("byActivityDesc", () => {
  test("orders more-recent tasks before older ones", () => {
    const tasks: TaskSummary[] = [
      summary({ id: "a", lastActivityAt: "2020-01-01T00:00:00.000Z" }),
      summary({ id: "b", lastActivityAt: "2020-03-01T00:00:00.000Z" }),
      summary({ id: "c", lastActivityAt: "2020-02-01T00:00:00.000Z" }),
    ];
    const sorted = [...tasks].sort(byActivityDesc).map((t) => t.id);
    expect(sorted).toEqual(["b", "c", "a"]);
  });

  test("equal timestamps preserve existing order", () => {
    const ts = "2020-06-01T00:00:00.000Z";
    const tasks: TaskSummary[] = [
      summary({ id: "x", lastActivityAt: ts }),
      summary({ id: "y", lastActivityAt: ts }),
    ];
    const sorted = [...tasks].sort(byActivityDesc).map((t) => t.id);
    expect(sorted).toEqual(["x", "y"]);
  });
});

describe("groupByArchivedMonth", () => {
  test("groups by archive month, not last activity, latest first", () => {
    const archived = (id: string, year: number, month: number, day: number) =>
      summary({ id, archivedAt: new Date(year, month, day, 12).toISOString() });
    expect(
      groupByArchivedMonth([
        archived("june-early", 2026, 5, 2),
        archived("december", 2026, 11, 1),
        archived("june-late", 2026, 5, 20),
        archived("last-june", 2025, 5, 20),
        summary({ id: "open" }),
      ]).map((g) => [g.label, g.tasks.map((t) => t.id)]),
    ).toEqual([
      ["December 2026", ["december"]],
      ["June 2026", ["june-late", "june-early"]],
      ["June 2025", ["last-june"]],
    ]);
  });
});

describe("groupByRecency", () => {
  test("splits on calendar days and drops empty groups", () => {
    const now = new Date(2026, 5, 10, 9);
    const at = (day: number, hour: number) =>
      new Date(2026, 5, day, hour).toISOString();
    const groups = groupByRecency(
      [
        summary({ id: "today", lastActivityAt: at(10, 0) }),
        summary({ id: "yesterday", lastActivityAt: at(9, 23) }),
        summary({ id: "six-days", lastActivityAt: at(4, 0) }),
        summary({ id: "seven-days", lastActivityAt: at(3, 23) }),
      ],
      now,
    );
    expect(groups.map((g) => [g.key, g.tasks.map((t) => t.id)])).toEqual([
      ["today", ["today"]],
      ["week", ["yesterday", "six-days"]],
      ["earlier", ["seven-days"]],
    ]);
  });
});

describe("groupByProject", () => {
  const task = (id: string, project: string, day: number, inputTokens = 0) =>
    summary({
      id,
      projectId: project,
      projectSlug: project,
      lastActivityAt: new Date(2026, 0, day).toISOString(),
      tokenTotals: { ...tokens(0), inputTokens },
    });

  test("orders by latest activity, sums tokens, and merges single-task projects last", () => {
    const groups = groupByProject([
      task("a1", "a", 1, 100),
      task("b1", "b", 2),
      task("a2", "a", 3, 50),
      task("b2", "b", 4),
      task("c1", "c", 9),
      task("d1", "d", 5),
    ]);
    expect(
      groups.map((g) => [g.projectSlug, g.tasks.map((t) => t.id)]),
    ).toEqual([
      ["b", ["b2", "b1"]],
      ["a", ["a2", "a1"]],
      [null, ["c1", "d1"]],
    ]);
    expect(groups[1]?.freshTokens).toBe(150);
  });

  test("a lone single-task project stays an ordinary group", () => {
    expect(groupByProject([task("a1", "a", 1)])[0]?.projectSlug).toBe("a");
  });
});

describe("partitionPinned", () => {
  test("moves pinned tasks into the pinned partition, sorted by activity", () => {
    const tasks: TaskSummary[] = [
      summary({ id: "plain", lastActivityAt: "2020-05-01T00:00:00.000Z" }),
      summary({
        id: "pinned-old",
        pinnedAt: "2020-01-01T00:00:00.000Z",
        lastActivityAt: "2020-02-01T00:00:00.000Z",
      }),
      summary({
        id: "pinned-new",
        pinnedAt: "2020-01-02T00:00:00.000Z",
        lastActivityAt: "2020-03-01T00:00:00.000Z",
      }),
    ];
    const { pinned, rest } = partitionPinned(tasks);
    expect(pinned.map((t) => t.id)).toEqual(["pinned-new", "pinned-old"]);
    expect(rest.map((t) => t.id)).toEqual(["plain"]);
  });

  test("sorts the rest partition by activity too", () => {
    const tasks: TaskSummary[] = [
      summary({ id: "older", lastActivityAt: "2020-01-01T00:00:00.000Z" }),
      summary({ id: "newer", lastActivityAt: "2020-02-01T00:00:00.000Z" }),
    ];
    const { pinned, rest } = partitionPinned(tasks);
    expect(pinned).toEqual([]);
    expect(rest.map((t) => t.id)).toEqual(["newer", "older"]);
  });

  test("yields an empty pinned partition when nothing is pinned", () => {
    const tasks: TaskSummary[] = [summary({ id: "a" }), summary({ id: "b" })];
    expect(partitionPinned(tasks).pinned).toEqual([]);
  });

  test("an archived task never lands in the pinned partition", () => {
    const tasks: TaskSummary[] = [
      summary({
        id: "archived-pinned",
        pinnedAt: "2020-01-01T00:00:00.000Z",
        archivedAt: "2020-06-01T00:00:00.000Z",
      }),
    ];
    const { pinned, rest } = partitionPinned(tasks);
    expect(pinned).toEqual([]);
    expect(rest.map((t) => t.id)).toEqual(["archived-pinned"]);
  });
});

describe("recentTasks", () => {
  const sorted = ["a", "b", "c", "d"].map((id) => summary({ id }));
  const ids = (currentId?: string) =>
    recentTasks(sorted, currentId, 3).map((task) => task.id);

  test("switching between listed tasks never moves the rows", () => {
    for (const id of ["a", "b", "c", undefined, "pinned elsewhere"])
      expect(ids(id)).toEqual(["a", "b", "c"]);
  });

  test("an open task too old for the list takes the last row", () => {
    expect(ids("d")).toEqual(["a", "b", "d"]);
  });
});
