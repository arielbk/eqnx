import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { ReEntryManifest, Session, Task, TaskDoc } from "@trace/core";
import {
  formatReEntryManifest,
  formatSessionSummary,
  formatTask,
  taskNotFoundMessage,
} from "./formatters.ts";

const task: Task = {
  id: "task-1",
  title: "Ship formatters",
  slug: "ship-formatters",
  description: "Move formatting behind a seam",
  createdAt: "2026-06-18T17:00:00.000Z",
  projectRoot: "/repo",
  projectId: "project-1",
  archivedAt: null,
  pinnedAt: null,
};

const session: Session = {
  id: "session-1",
  transcriptPath: "/tmp/session.jsonl",
  tool: "codex",
  model: "gpt-5-codex",
  title: null,
  taskId: "task-1",
  parentSessionId: null,
  origin: "root",
  subagentType: null,
  agentId: null,
  createdAt: "2026-06-18T17:01:00.000Z",
  updatedAt: "2026-06-18T17:01:00.000Z",
  machineId: "machine-test",
  tokenTotals: {
    inputTokens: 0,
    outputTokens: 0,
    cacheCreationInputTokens: 0,
    cacheReadInputTokens: 0,
    totalTokens: 0,
  },
};

const doc: TaskDoc = {
  taskId: "task-1",
  path: "/tmp/spec.md",
  createdAt: "2026-06-18T17:02:00.000Z",
};

test("formatTask renders task details with sessions and docs", () => {
  expect(formatTask(task, [session], [doc])).toBe(
    [
      "slug: ship-formatters",
      "id: task-1",
      "title: Ship formatters",
      "description: Move formatting behind a seam",
      "createdAt: 2026-06-18T17:00:00.000Z",
      "projectRoot: /repo",
      "sessions:",
      "- session-1\tcodex\t/tmp/session.jsonl",
      "docs:",
      "- /tmp/spec.md",
      "",
    ].join("\n"),
  );
});

test("formatTask omits optional sections when sessions and docs are absent", () => {
  expect(formatTask({ ...task, description: undefined })).toBe(
    [
      "slug: ship-formatters",
      "id: task-1",
      "title: Ship formatters",
      "createdAt: 2026-06-18T17:00:00.000Z",
      "projectRoot: /repo",
      "",
    ].join("\n"),
  );
});

test("formatSessionSummary renders the resolved transcript path", () => {
  expect(formatSessionSummary(session)).toBe("session-1\tcodex\t/tmp/session.jsonl\n");
  expect(formatSessionSummary({ ...session, model: null })).toBe(
    "session-1\tcodex\t/tmp/session.jsonl\n",
  );
});

test("formatReEntryManifest renders an empty doc index and omits an absent session", () => {
  const manifest: ReEntryManifest = {
    task: {
      id: "task-1",
      title: "Ship formatters",
      description: "Move formatting behind a seam",
      projectRoot: "/repo",
    },
    taskDocsDir: "/trace/tasks/ship-formatters/docs",
    docs: [],
  };

  expect(formatReEntryManifest(manifest)).toBe(
    [
      "task:",
      "  id: task-1",
      "  title: Ship formatters",
      "  description: Move formatting behind a seam",
      "  projectRoot: /repo",
      "taskDocsDir: /trace/tasks/ship-formatters/docs",
      "docs: []",
      "",
    ].join("\n"),
  );
});

test("formatReEntryManifest tells the agent a task looks done — an offer, never an action", () => {
  const manifest: ReEntryManifest = {
    task: { id: "task-1", title: "Ship formatters", projectRoot: "/repo" },
    taskDocsDir: "/trace/tasks/ship-formatters/docs",
    docs: [],
    archiveSuggested: true,
  };

  expect(formatReEntryManifest(manifest)).toBe(
    [
      "task:",
      "  id: task-1",
      "  title: Ship formatters",
      "  projectRoot: /repo",
      "taskDocsDir: /trace/tasks/ship-formatters/docs",
      "docs: []",
      "archiveSuggestion:",
      "  looksDone: true",
      "  reason: state.md's Next step says this task is done, and no work has started since.",
      "  action: Offer once to archive it. Only if the user says yes, run `eqnx task archive task-1`. If the user keeps working, drop it.",
      "",
    ].join("\n"),
  );
});

test("formatReEntryManifest renders state, the doc index, and the prior session", () => {
  // A transcript this machine can actually read — the ordinary case, where the
  // pointer needs no qualification.
  const transcriptPath = join(
    mkdtempSync(join(tmpdir(), "trace-formatters-")),
    "session.jsonl",
  );
  writeFileSync(transcriptPath, "");
  const manifest: ReEntryManifest = {
    task: {
      id: "task-1",
      title: "Ship formatters",
      projectRoot: "/repo",
    },
    taskDocsDir: "/trace/tasks/ship-formatters/docs",
    state: { path: "/trace/tasks/ship-formatters/docs/state.md" },
    docs: [
      {
        title: "Formatter Spec",
        description: "Why formatting moved behind a seam",
        path: "/tmp/spec.md",
      },
      { title: "notes.md", path: "/tmp/notes.md" },
    ],
    lastSession: {
      id: "session-1",
      transcriptPath,
      tool: "codex",
      model: "gpt-5-codex",
      createdAt: "2026-06-18T17:01:00.000Z",
    },
  };

  expect(formatReEntryManifest(manifest)).toBe(
    [
      "task:",
      "  id: task-1",
      "  title: Ship formatters",
      "  projectRoot: /repo",
      "state:",
      "  path: /trace/tasks/ship-formatters/docs/state.md",
      "taskDocsDir: /trace/tasks/ship-formatters/docs",
      "docs:",
      "- title: Formatter Spec",
      "  description: Why formatting moved behind a seam",
      "  path: /tmp/spec.md",
      "- title: notes.md",
      "  path: /tmp/notes.md",
      "lastSession:",
      "  id: session-1",
      "  tool: codex",
      `  transcript: ${transcriptPath}`,
      "  model: gpt-5-codex",
      "",
    ].join("\n"),
  );
});

test("formatReEntryManifest marks a transcript that is not on this machine", () => {
  // What a session synced from another machine leaves behind: the row, and a
  // locator pointing at that machine's disk.
  const manifest: ReEntryManifest = {
    task: { id: "task-1", title: "Ship formatters", projectRoot: "/repo" },
    taskDocsDir: "/trace/tasks/ship-formatters/docs",
    docs: [],
    lastSession: {
      id: "session-1",
      transcriptPath: "/machine-a/.claude/projects/session.jsonl",
      tool: "claude",
      model: null,
      createdAt: "2026-06-18T17:01:00.000Z",
    },
  };

  expect(formatReEntryManifest(manifest)).toContain(
    "  transcript: /machine-a/.claude/projects/session.jsonl (not on this machine)",
  );
});

test("formatReEntryManifest renders historical last-worked-on git context", () => {
  const manifest: ReEntryManifest = {
    task: {
      id: "task-1",
      title: "Ship formatters",
      projectRoot: "/repo",
    },
    taskDocsDir: "/trace/tasks/ship-formatters/docs",
    lastWorkedOn: {
      branch: "main",
      worktree: "feature-checkout",
    },
    docs: [],
  };

  expect(formatReEntryManifest(manifest)).toBe(
    [
      "task:",
      "  id: task-1",
      "  title: Ship formatters",
      "  projectRoot: /repo",
      "taskDocsDir: /trace/tasks/ship-formatters/docs",
      "lastWorkedOn:",
      "  branch: main",
      "  worktree: feature-checkout",
      "docs: []",
      "",
    ].join("\n"),
  );
});

test("taskNotFoundMessage includes near candidates when they match the ref", () => {
  expect(taskNotFoundMessage([task], "format")).toBe(
    [
      "Task not found: format",
      "Near candidates:",
      "  ship-formatters \u2014 Ship formatters",
    ].join("\n"),
  );
});

test("taskNotFoundMessage omits near candidates when none match", () => {
  expect(taskNotFoundMessage([task], "missing")).toBe("Task not found: missing");
});

test("formatReEntryManifest marks promoted docs as living in the repo", () => {
  const manifest: ReEntryManifest = {
    task: { id: "task-1", title: "Ship formatters", projectRoot: "/repo" },
    taskDocsDir: "/trace/tasks/ship-formatters/docs",
    docs: [
      {
        title: "Checkout PRD",
        path: "/repo/docs/checkout.prd.md",
        promoted: { repoPath: "docs/checkout.prd.md", missing: false },
      },
      {
        title: "plan.md",
        path: "/repo/docs/plan.md",
        promoted: { repoPath: "docs/plan.md", missing: true },
      },
      {
        title: "notes.md",
        path: "/repo/.worktrees/other/docs/notes.md",
        promoted: {
          repoPath: "docs/notes.md",
          missing: false,
          otherCheckout: "/repo/.worktrees/other",
        },
      },
    ],
  };

  expect(formatReEntryManifest(manifest)).toContain(
    [
      "docs:",
      "- title: Checkout PRD",
      "  path: /repo/docs/checkout.prd.md",
      "  inRepo: docs/checkout.prd.md",
      "- title: plan.md",
      "  path: /repo/docs/plan.md (not on this machine)",
      "  inRepo: docs/plan.md",
      "- title: notes.md",
      "  path: /repo/.worktrees/other/docs/notes.md (from another checkout: /repo/.worktrees/other; read-only)",
      "  inRepo: docs/notes.md",
    ].join("\n"),
  );
});
