import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openTraceStore, resolveTaskDocsDir } from "@trace/core";
import { expect, test, vi } from "vitest";
import {
  taskAddDocOperation,
  taskArchiveOperation,
  taskCaptureOperation,
  taskCreateOperation,
  taskListOperation,
  taskMoveDocOperation,
  taskShowOperation,
  taskUnarchiveOperation,
  taskUpdateDocOperation,
  taskUpdateOperation,
} from "./task-operations.ts";
import type { Env } from "./seam.ts";

function withTempContext(run: (ctx: { env: Env; cwd: string; stdin: string }) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "trace-task-ops-"));
  const env: Env = { ...process.env, TRACE_DB: join(dir, "trace.sqlite") };

  try {
    run({ env, cwd: dir, stdin: "" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("task create and show round-trip through direct operations", () => {
  withTempContext((ctx) => {
    const created = taskCreateOperation(
      ["Checkout flow", "--description", "Tighten the cart path"],
      ctx,
    );
    expect(created).toMatchObject({ exitCode: 0, stdout: "checkout-flow\n" });
    expect(created.stderr).toContain("created new project");

    const shown = taskShowOperation(["checkout-flow"], ctx);

    expect(shown.exitCode).toBe(0);
    expect(shown.stdout).toContain("slug: checkout-flow\n");
    expect(shown.stdout).toContain("title: Checkout flow\n");
    expect(shown.stdout).toContain("description: Tighten the cart path\n");
  });
});

test("task update changes the persisted description", () => {
  withTempContext((ctx) => {
    const slug = taskCreateOperation(["Checkout flow"], ctx).stdout.trim();

    const updated = taskUpdateOperation(
      [slug, "--description", "Second pass"],
      ctx,
    );

    expect(updated.exitCode).toBe(0);
    expect(updated.stdout).toContain("description: Second pass\n");

    const store = openTraceStore(ctx.env.TRACE_DB as string);
    try {
      expect(store.getTaskByRef(slug)?.description).toBe("Second pass");
    } finally {
      store.close();
    }
  });
});

test("task update changes the title and keeps the slug", () => {
  withTempContext((ctx) => {
    const slug = taskCreateOperation(["Checkout flow"], ctx).stdout.trim();

    const updated = taskUpdateOperation([slug, "--title", "Cart wizard"], ctx);

    expect(updated.exitCode).toBe(0);
    expect(updated.stdout).toContain("title: Cart wizard\n");
    expect(updated.stdout).toContain("slug: checkout-flow\n");

    const store = openTraceStore(ctx.env.TRACE_DB as string);
    try {
      expect(store.getTaskByRef(slug)?.title).toBe("Cart wizard");
    } finally {
      store.close();
    }
  });
});

test("task list prints task summaries, most recently active first", () => {
  withTempContext((ctx) => {
    taskCreateOperation(["Checkout"], ctx);
    taskCreateOperation(["Review"], ctx);

    expect(taskListOperation([], ctx)).toEqual({
      exitCode: 0,
      stdout: "review\tReview\ncheckout\tCheckout\n",
      stderr: "",
    });
  });
});

function withTwoProjects(
  run: (ctx: { env: Env; cwd: string; stdin: string }, other: string) => void,
): void {
  withTempContext(({ env, cwd }) => {
    const [here, other] = ["here", "other"].map((name) => {
      const root = join(cwd, name);
      mkdirSync(join(root, ".git"), { recursive: true });
      return root;
    }) as [string, string];
    const ctx = { env, cwd: here, stdin: "" };
    taskCreateOperation(["Open here", "--description", "Still going"], ctx);
    taskCreateOperation(["Done here"], ctx);
    taskCreateOperation(["Open there"], { ...ctx, cwd: other });
    const store = openTraceStore(env.TRACE_DB as string);
    try {
      store.archiveTask("done-here");
    } finally {
      store.close();
    }
    run(ctx, other);
  });
}

test("task list shows only the current project's open tasks", () => {
  withTwoProjects((ctx) => {
    expect(taskListOperation([], ctx).stdout).toBe("open-here\tOpen here\n");
  });
});

test("task list --project accepts a slug or a directory", () => {
  withTwoProjects((ctx, other) => {
    for (const ref of ["other", other]) {
      expect(taskListOperation(["--project", ref], ctx).stdout).toBe(
        "open-there\tOpen there\n",
      );
    }
    expect(taskListOperation(["--project", "missing"], ctx).exitCode).not.toBe(0);
  });
});

test("task list --all-projects names each project and --archived marks archived tasks", () => {
  withTwoProjects((ctx) => {
    const open = taskListOperation(["--all-projects"], ctx).stdout;
    expect(open.trim().split("\n").sort()).toEqual([
      "open-here\tOpen here\there",
      "open-there\tOpen there\tother",
    ]);
    expect(taskListOperation(["--archived"], ctx).stdout).toContain(
      "done-here\tDone here\tarchived\n",
    );
  });
});

test("task list --json includes the project, description, and archived date", () => {
  withTwoProjects((ctx) => {
    const rows = JSON.parse(taskListOperation(["--json", "--archived"], ctx).stdout);
    expect(rows).toHaveLength(2);
    expect(rows).toContainEqual({
      slug: "open-here",
      title: "Open here",
      description: "Still going",
      project: "here",
      archivedAt: null,
    });
    expect(rows).toContainEqual(
      expect.objectContaining({ slug: "done-here", archivedAt: expect.any(String) }),
    );
  });
});

test("task list rejects unknown and conflicting options", () => {
  withTwoProjects((ctx) => {
    for (const args of [
      ["--open"],
      ["other"],
      ["--project"],
      ["--project", "other", "--all-projects"],
    ]) {
      const result = taskListOperation(args, ctx);
      expect(result.exitCode).not.toBe(0);
      expect(result.stderr).toContain("Usage: eqnx task list");
    }
  });
});

test("task list from an untracked directory reports it without registering a project", () => {
  withTwoProjects((ctx) => {
    const untracked = join(ctx.cwd, "..", "untracked");
    mkdirSync(join(untracked, ".git"), { recursive: true });
    const result = taskListOperation(["--json"], { ...ctx, cwd: untracked });
    expect(result).toMatchObject({ exitCode: 0, stdout: "[]\n" });
    expect(result.stderr).toContain("No EQNX project found");

    const store = openTraceStore(ctx.env.TRACE_DB as string);
    try {
      expect(store.getProjectBySlug("untracked")).toBeNull();
    } finally {
      store.close();
    }
  });
});

test("task show reports when a task is archived", () => {
  withTwoProjects((ctx) => {
    expect(taskShowOperation(["done-here"], ctx).stdout).toMatch(/^archivedAt: \d{4}-/m);
    expect(taskShowOperation(["open-here"], ctx).stdout).not.toContain("archivedAt");
  });
});

test("task capture defaults the doc title to the task title", () => {
  withTempContext((ctx) => {
    const docPath = join(ctx.cwd, "notes.md");
    writeFileSync(docPath, "some captured body\n");

    const result = taskCaptureOperation(["Captured task", "--doc", docPath], ctx);
    expect(result.exitCode).toBe(0);
    const taskId = result.stdout.trim();

    const store = openTraceStore(ctx.env.TRACE_DB as string);
    try {
      const [doc] = store.listDocsForTask(taskId);
      expect(doc?.title).toBe("Captured task");
    } finally {
      store.close();
    }
  });
});

test("task capture triggers sync after writing its document", () => {
  withTempContext((ctx) => {
    const triggerSync = vi.fn();
    const docPath = join(ctx.cwd, "notes.md");
    writeFileSync(docPath, "captured body\n");

    const result = taskCaptureOperation(
      ["Captured task", "--doc", docPath],
      { ...ctx, triggerSync },
    );

    expect(result.exitCode).toBe(0);
    expect(triggerSync).toHaveBeenCalledOnce();
  });
});

test("task add-doc triggers sync after registering a document (handoff path)", () => {
  withTempContext((ctx) => {
    const slug = taskCreateOperation(["Handoff task"], ctx).stdout.trim();
    const docPath = join(ctx.cwd, "state.md");
    writeFileSync(docPath, "# state\n");
    const triggerSync = vi.fn();

    const result = taskAddDocOperation([slug, docPath], { ...ctx, triggerSync });

    expect(result.exitCode).toBe(0);
    expect(triggerSync).toHaveBeenCalledOnce();
  });
});

test("task add-doc does not trigger sync when the task is not found", () => {
  withTempContext((ctx) => {
    const docPath = join(ctx.cwd, "state.md");
    writeFileSync(docPath, "# state\n");
    const triggerSync = vi.fn();

    const result = taskAddDocOperation(["no-such-task", docPath], {
      ...ctx,
      triggerSync,
    });

    expect(result.exitCode).toBe(1);
    expect(triggerSync).not.toHaveBeenCalled();
  });
});

test("task archive and unarchive round-trip, syncing each change", () => {
  withTempContext((base) => {
    const triggerSync = vi.fn();
    const ctx = { ...base, triggerSync };
    const slug = taskCreateOperation(["Finished work"], base).stdout.trim();

    const archived = taskArchiveOperation([slug], ctx);
    expect(archived).toMatchObject({ exitCode: 0, stderr: "" });
    expect(archived.stdout).toContain(`eqnx task unarchive ${slug}`);
    expect(taskListOperation([], ctx).stdout).toBe("");
    expect(triggerSync).toHaveBeenCalledTimes(1);

    expect(taskUnarchiveOperation([slug], ctx).exitCode).toBe(0);
    expect(taskListOperation([], ctx).stdout).toContain(slug);
    expect(triggerSync).toHaveBeenCalledTimes(2);
  });
});

test("unarchiving a task restores the link to the session that was on it", () => {
  withTempContext((ctx) => {
    const slug = taskCreateOperation(["Finished work"], ctx).stdout.trim();
    const store = openTraceStore(ctx.env.TRACE_DB as string);
    try {
      const task = store.getTaskByRef(slug)!;
      store.registerSession({
        id: "session-1",
        transcriptPath: join(ctx.cwd, "session-1.jsonl"),
        tool: "codex",
      });
      store.assignSession("session-1", task.id);
      const active = () => store.resolveActiveTask("session-1", ctx.cwd);
      const bound = active();
      expect(bound.kind).toBe("bound");

      taskArchiveOperation([slug], ctx);
      expect(active().kind).not.toBe("bound");
      taskUnarchiveOperation([slug], ctx);
      expect(active()).toEqual(bound);
    } finally {
      store.close();
    }
  });
});

test("task archive repeated keeps the original date and does not sync", () => {
  withTempContext((ctx) => {
    const slug = taskCreateOperation(["Finished work"], ctx).stdout.trim();
    const store = openTraceStore(ctx.env.TRACE_DB as string);
    const { archivedAt } = store.archiveTask(slug);
    store.close();
    const triggerSync = vi.fn();

    const result = taskArchiveOperation([slug], { ...ctx, triggerSync });

    expect(result).toMatchObject({
      exitCode: 0,
      stdout: `${slug} is already archived.\n`,
    });
    expect(taskShowOperation([slug], ctx).stdout).toContain(
      `archivedAt: ${archivedAt}\n`,
    );
    expect(triggerSync).not.toHaveBeenCalled();
  });
});

test("task archive and unarchive reject bad input without changing anything", () => {
  withTempContext((base) => {
    const triggerSync = vi.fn();
    const ctx = { ...base, triggerSync };
    const slug = taskCreateOperation(["Open work"], base).stdout.trim();

    for (const operation of [taskArchiveOperation, taskUnarchiveOperation]) {
      expect(operation([], ctx).exitCode).toBe(2);
      expect(operation([slug, "extra"], ctx).exitCode).toBe(2);
      expect(operation(["--force"], ctx).exitCode).toBe(2);
      expect(operation(["no-such-task"], ctx)).toMatchObject({
        exitCode: 1,
        stderr: "Task not found: no-such-task\n",
      });
      expect(operation([slug, "--help"], ctx).stdout).toMatch(/^Usage: eqnx task /);
    }
    expect(taskUnarchiveOperation([slug], ctx).stdout).toBe(
      `${slug} is not archived.\n`,
    );
    expect(taskListOperation([], ctx).stdout).toContain(slug);
    expect(triggerSync).not.toHaveBeenCalled();
  });
});

test("task update-doc triggers sync after updating a document (handoff path)", () => {
  withTempContext((ctx) => {
    const slug = taskCreateOperation(["Handoff task"], ctx).stdout.trim();
    const docPath = join(ctx.cwd, "state.md");
    writeFileSync(docPath, "# state\n");
    taskAddDocOperation([slug, docPath], ctx);
    const triggerSync = vi.fn();

    const result = taskUpdateDocOperation(
      [slug, docPath, "--description", "Handoff state"],
      { ...ctx, triggerSync },
    );

    expect(result.exitCode).toBe(0);
    expect(triggerSync).toHaveBeenCalledOnce();
  });
});

test("task update-doc rejects a path that does not exist and changes nothing", () => {
  withTempContext((ctx) => {
    const { slug, docsDir } = seedPromotable(ctx);
    const triggerSync = vi.fn();
    const shownBefore = taskShowOperation([slug], ctx).stdout;

    for (const path of ["findings.md", join(ctx.cwd, "findings.md")]) {
      const result = taskUpdateDocOperation([slug, path, "--title", "Findings"], {
        ...ctx,
        triggerSync,
      });
      expect(result).toMatchObject({ exitCode: 1, stdout: "" });
      expect(result.stderr).toContain(
        `Doc not found: ${join(ctx.cwd, "findings.md")}`,
      );
    }

    expect(taskShowOperation([slug], ctx).stdout).toBe(shownBefore);
    expect(existsSync(join(docsDir, "state.md"))).toBe(false);
    expect(triggerSync).not.toHaveBeenCalled();
  });
});

test("task update-doc finds a doc by its name in the task's docs folder", () => {
  withTempContext((ctx) => {
    const { slug, docPath } = seedPromotable(ctx);
    const context = { ...ctx, triggerSync: vi.fn() };
    const update = () =>
      taskUpdateDocOperation(
        [slug, "checkout.prd.md", "--title", "PRD"],
        context,
      ).stdout;

    expect(update()).toBe(`${slug}\t${docPath}\n`);

    // A file of that name in the current folder still comes first.
    const here = join(ctx.cwd, "checkout.prd.md");
    writeFileSync(here, "# Here\n");
    expect(update()).toBe(`${slug}\t${here}\n`);
  });
});

test("task update-doc never looks above the task's docs folder", () => {
  withTempContext((ctx) => {
    const { slug, docsDir } = seedPromotable(ctx);
    writeFileSync(join(docsDir, "..", "other.md"), "# Other\n");
    expect(
      taskUpdateDocOperation([slug, "../other.md", "--title", "Other"], ctx),
    ).toMatchObject({ exitCode: 1 });
  });
});

test("task update-doc still labels a moved doc whose repository file is not here", () => {
  withTempContext((ctx) => {
    const { slug, docPath } = seedPromotable(ctx);
    const context = { ...ctx, triggerSync: vi.fn() };
    taskMoveDocOperation([slug, docPath, "--to", "repo"], context);
    const repoPath = join(ctx.cwd, "docs", "checkout.prd.md");
    rmSync(repoPath);

    for (const path of ["checkout.prd.md", repoPath]) {
      expect(
        taskUpdateDocOperation([slug, path, "--title", "PRD"], context),
      ).toMatchObject({ exitCode: 0 });
    }
    expect(
      withStoreDocs(ctx.env, slug).map((doc) => [doc.path, doc.title]),
    ).toContainEqual([repoPath, "PRD"]);
  });
});

function captureWithFlags(
  ctx: { env: Env; cwd: string; stdin: string },
  flags: string[],
) {
  const docPath = join(ctx.cwd, "notes.md");
  writeFileSync(docPath, "some captured body\n");

  const result = taskCaptureOperation(
    ["Captured task", "--doc", docPath, ...flags],
    ctx,
  );
  expect(result.exitCode).toBe(0);

  const store = openTraceStore(ctx.env.TRACE_DB as string);
  try {
    const task = store.getTaskByRef(result.stdout.trim());
    const [doc] = store.listDocsForTask(result.stdout.trim());
    return { result, task, doc };
  } finally {
    store.close();
  }
}

test("task capture --description describes the task and falls back to the doc", () => {
  withTempContext((ctx) => {
    const { task, doc } = captureWithFlags(ctx, [
      "--title",
      "Spec sketch",
      "--description",
      "First cut",
    ]);

    expect(task?.title).toBe("Captured task");
    expect(task?.description).toBe("First cut");
    expect(doc?.title).toBe("Spec sketch");
    expect(doc?.description).toBe("First cut");
  });
});

test("task capture --doc-description describes the doc separately", () => {
  withTempContext((ctx) => {
    const { result, task, doc } = captureWithFlags(ctx, [
      "--description",
      "Why the task exists",
      "--doc-description",
      "What the doc holds",
    ]);

    expect(task?.description).toBe("Why the task exists");
    expect(doc?.description).toBe("What the doc holds");
    expect(result.stderr).not.toContain("Reminder:");
  });
});

test("task capture with only --doc-description reminds about the task alone", () => {
  withTempContext((ctx) => {
    const { result, task, doc } = captureWithFlags(ctx, [
      "--doc-description",
      "What the doc holds",
    ]);

    expect(task?.description ?? null).toBeNull();
    expect(doc?.description).toBe("What the doc holds");
    expect(result.stderr).toContain(
      "eqnx task update captured-task --description",
    );
    expect(result.stderr).not.toContain("update-doc");
  });
});

test("task capture without a description still exits 0 but prints a reminder", () => {
  withTempContext((ctx) => {
    const { result, task, doc } = captureWithFlags(ctx, []);

    expect(task?.description ?? null).toBeNull();
    expect(doc?.description ?? null).toBeNull();
    expect(result.stderr).toContain(
      "eqnx task update captured-task --description",
    );
    // The doc's reminder must point at `update-doc`: `add-doc` no-ops on the
    // doc capture just created (existing (task_id, path) row returns early).
    expect(result.stderr).toContain("eqnx task update-doc");
    expect(result.stderr).not.toContain("task add-doc");
  });
});

test("task capture --doc-description without a value is a usage error", () => {
  withTempContext((ctx) => {
    const result = taskCaptureOperation(["Captured task", "--doc-description"], ctx);

    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain("[--doc-description <text>]");
  });
});

test("task capture with --description stays quiet", () => {
  withTempContext((ctx) => {
    const docPath = join(ctx.cwd, "notes.md");
    writeFileSync(docPath, "some captured body\n");

    const result = taskCaptureOperation(
      ["Captured task", "--doc", docPath, "--description", "All set"],
      ctx,
    );
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain("created new project");
    expect(result.stderr).not.toContain("Reminder:");
  });
});

test("task show reports a missing ref with exit code 1", () => {
  withTempContext((ctx) => {
    expect(taskShowOperation(["missing"], ctx)).toEqual({
      exitCode: 1,
      stdout: "",
      stderr: "Task not found: missing\n",
    });
  });
});

function withStoreDocs(env: Env, slug: string) {
  const store = openTraceStore(env.TRACE_DB as string);
  try {
    return store.listDocsForTask(slug);
  } finally {
    store.close();
  }
}

function seedPromotable(ctx: { env: Env; cwd: string; stdin: string }) {
  const slug = taskCreateOperation(["Checkout flow"], ctx).stdout.trim();
  const docsDir = resolveTaskDocsDir(ctx.env.TRACE_DB as string, slug);
  mkdirSync(docsDir, { recursive: true });
  const docPath = join(docsDir, "checkout.prd.md");
  writeFileSync(docPath, "# Checkout PRD\n");
  return { slug, docsDir, docPath };
}

test("task move-doc moves a doc into the repo's docs dir and keeps it listed", () => {
  withTempContext((ctx) => {
    const { slug, docPath } = seedPromotable(ctx);
    const triggerSync = vi.fn();

    const result = taskMoveDocOperation([slug, docPath, "--to", "repo"], {
      ...ctx,
      triggerSync,
    });

    const target = join(ctx.cwd, "docs", "checkout.prd.md");
    expect(result).toMatchObject({ exitCode: 0, stdout: `${slug}\t${target}\n` });
    expect(result.stderr).toContain("docs/checkout.prd.md");
    expect(readFileSync(target, "utf8")).toBe("# Checkout PRD\n");
    expect(existsSync(docPath)).toBe(false);
    expect(triggerSync).toHaveBeenCalledOnce();

    // The state.md footer indexes the doc at its new home.
    const shown = taskShowOperation([slug], ctx);
    expect(shown.stdout).toContain(target);
  });
});

test("task move-doc takes the doc by its name in the docs dir and a --to path", () => {
  withTempContext((ctx) => {
    const { slug } = seedPromotable(ctx);

    const result = taskMoveDocOperation(
      [slug, "checkout.prd.md", "--to", "repo", "--path", "specs/checkout.md"],
      { ...ctx, triggerSync: vi.fn() },
    );

    expect(result.exitCode).toBe(0);
    expect(readFileSync(join(ctx.cwd, "specs", "checkout.md"), "utf8")).toBe(
      "# Checkout PRD\n",
    );
  });
});

test("task move-doc refuses to overwrite an existing repo file", () => {
  withTempContext((ctx) => {
    const { slug, docPath } = seedPromotable(ctx);
    mkdirSync(join(ctx.cwd, "docs"));
    writeFileSync(join(ctx.cwd, "docs", "checkout.prd.md"), "# Theirs\n");
    const triggerSync = vi.fn();

    const result = taskMoveDocOperation([slug, docPath, "--to", "repo"], {
      ...ctx,
      triggerSync,
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("already exists");
    expect(existsSync(docPath)).toBe(true);
    expect(triggerSync).not.toHaveBeenCalled();
  });
});

test("task move-doc explains its usage", () => {
  withTempContext((ctx) => {
    expect(taskMoveDocOperation([], ctx)).toMatchObject({ exitCode: 2 });
    expect(taskMoveDocOperation(["--help"], ctx).stdout).toContain(
      "eqnx task move-doc <ref> <path> --to <repo|task>",
    );
    const { slug, docPath } = seedPromotable(ctx);
    expect(
      taskMoveDocOperation([slug, docPath, "--bogus"], ctx).stderr,
    ).toContain("Unknown option: --bogus");
  });
});

test("task move-doc restores repository edits using the original task filename", () => {
  withTempContext((ctx) => {
    const { slug, docPath } = seedPromotable(ctx);
    const triggerSync = vi.fn();
    const context = { ...ctx, triggerSync };
    expect(
      taskMoveDocOperation(
        [slug, docPath, "--to", "repo", "--path", "specs/renamed.md"],
        context,
      ).exitCode,
    ).toBe(0);
    const repoPath = join(ctx.cwd, "specs", "renamed.md");
    writeFileSync(repoPath, "# Repository edit\n");
    expect(
      taskMoveDocOperation([slug, "checkout.prd.md", "--to", "task"], context)
        .exitCode,
    ).toBe(0);
    expect(readFileSync(docPath, "utf8")).toBe("# Repository edit\n");
    expect(existsSync(repoPath)).toBe(false);
    expect(taskShowOperation([slug], ctx).stdout).toContain(docPath);
    expect(triggerSync).toHaveBeenCalledTimes(2);
  });
});
