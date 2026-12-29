import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openTraceStore, resolveTaskDocsDir } from "@trace/core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { taskRemoveDocOperation } from "./remove-doc.ts";
import type { Store } from "./seam.ts";
import {
  taskAddDocOperation,
  taskCreateOperation,
  taskMoveDocOperation,
} from "./task-operations.ts";

let root: string;
let repo: string;
let slug: string;
let docsDir: string;
let trash: string;
const triggerSync = vi.fn();

const ctx = () => ({
  env: { ...process.env, TRACE_DB: join(root, "home", "trace.sqlite") },
  cwd: repo,
  stdin: "",
  triggerSync,
});
const remove = (...args: string[]) =>
  taskRemoveDocOperation([slug, ...args], ctx());

function withDb<T>(use: (store: Store) => T): T {
  const store = openTraceStore(ctx().env.TRACE_DB);
  try {
    return use(store);
  } finally {
    store.close();
  }
}
const listed = () =>
  withDb((store) =>
    store
      .listDocsForTask(slug)
      .map((doc) => doc.path)
      .filter((path) => path !== join(docsDir, "state.md")),
  );
const state = () => readFileSync(join(docsDir, "state.md"), "utf8");

function add(path: string, content = "# Doc\n"): string {
  writeFileSync(path, content);
  expect(taskAddDocOperation([slug, path], ctx())).toMatchObject({
    exitCode: 0,
  });
  triggerSync.mockClear();
  return path;
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "eqnx-remove-doc-")));
  repo = join(root, "repo");
  mkdirSync(repo);
  slug = taskCreateOperation(["Checkout flow"], ctx()).stdout.trim();
  docsDir = resolveTaskDocsDir(ctx().env.TRACE_DB, slug);
  mkdirSync(docsDir, { recursive: true });
  trash = join(root, "home", "trash", slug);
  triggerSync.mockClear();
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test("unlists a doc outside the task folder and says where the file is", () => {
  const path = add(join(repo, "notes.md"));
  expect(state()).toContain("notes.md");

  const result = remove("notes.md");

  expect(result).toMatchObject({ exitCode: 0, stderr: "" });
  expect(result.stdout).toContain(path);
  expect(existsSync(path)).toBe(true);
  expect(listed()).toEqual([]);
  expect(state()).not.toContain("notes.md");
  expect(triggerSync).toHaveBeenCalledOnce();
});

test("never deletes a file outside the task folder, even with --delete-file", () => {
  const path = add(join(repo, "notes.md"));
  const result = remove("notes.md", "--delete-file");
  expect(result).toMatchObject({ exitCode: 1 });
  expect(result.stderr).toContain("--delete-file");
  expect(existsSync(path)).toBe(true);
  expect(listed()).toEqual([path]);
  expect(triggerSync).not.toHaveBeenCalled();
});

test("removes a registered doc whose file is missing", () => {
  const path = add(join(repo, "findings.md"));
  rmSync(path);
  // The task's own doc of that name is not the one the mistake registered.
  const own = join(docsDir, "findings.md");
  writeFileSync(own, "# Findings\n");

  const result = remove("findings.md");

  expect(result).toMatchObject({ exitCode: 0 });
  expect(result.stdout).toContain("no file");
  expect(listed()).toEqual([own]);
});

test("removes a missing doc that an older version recorded by a relative path", () => {
  withDb((store) => store.addTaskDoc(slug, "old/findings.md"));
  expect(remove("old/findings.md")).toMatchObject({ exitCode: 0 });
  expect(listed()).toEqual([]);
});

test("refuses to unlist a doc in the task folder without --delete-file", () => {
  const path = add(join(docsDir, "spec.md"));
  const result = remove("spec.md");
  expect(result).toMatchObject({ exitCode: 1 });
  expect(result.stderr).toContain("--delete-file");
  expect(existsSync(path)).toBe(true);
  expect(listed()).toEqual([path]);
  expect(triggerSync).not.toHaveBeenCalled();
});

test("--delete-file moves the file to the trash without overwriting what is there", () => {
  for (const content of ["first", "second", "third"]) {
    const path = add(join(docsDir, "spec.md"), content);
    const result = remove("spec.md", "--delete-file");
    expect(result).toMatchObject({ exitCode: 0 });
    expect(result.stdout).toContain(trash);
    expect(existsSync(path)).toBe(false);
  }
  expect(listed()).toEqual([]);
  expect(state()).not.toContain("spec.md");
  expect(readdirSync(trash).sort()).toEqual([
    "spec-2.md",
    "spec-3.md",
    "spec.md",
  ]);
  expect(readFileSync(join(trash, "spec.md"), "utf8")).toBe("first");
  expect(readFileSync(join(trash, "spec-3.md"), "utf8")).toBe("third");
});

test("a doc reached through a link into the task folder counts as inside it", () => {
  symlinkSync(docsDir, join(repo, "linked"));
  add(join(repo, "linked", "spec.md"));
  expect(remove("linked/spec.md")).toMatchObject({ exitCode: 1 });
  expect(remove("linked/spec.md", "--delete-file")).toMatchObject({
    exitCode: 0,
  });
  expect(listed()).toEqual([]);
  expect(existsSync(join(trash, "spec.md"))).toBe(true);
});

test("a link out of the task folder leads to a file that is left alone", () => {
  const outside = join(repo, "outside");
  mkdirSync(outside);
  symlinkSync(outside, join(docsDir, "linked"));
  add(join(docsDir, "linked", "notes.md"));
  expect(remove("linked/notes.md", "--delete-file")).toMatchObject({
    exitCode: 1,
  });
  expect(remove("linked/notes.md")).toMatchObject({ exitCode: 0 });
  expect(existsSync(join(outside, "notes.md"))).toBe(true);
  expect(listed()).toEqual([]);
});

test("unlists a doc that was moved to the repository and keeps the file there", () => {
  add(join(docsDir, "prd.md"));
  taskMoveDocOperation([slug, "prd.md", "--to", "repo"], ctx());
  const moved = join(repo, "docs", "prd.md");
  expect(listed()).toEqual([moved]);

  expect(remove("prd.md", "--delete-file")).toMatchObject({ exitCode: 1 });
  expect(listed()).toEqual([moved]);

  const result = remove("docs/prd.md");
  expect(result).toMatchObject({ exitCode: 0 });
  expect(result.stdout).toContain(moved);
  expect(existsSync(moved)).toBe(true);
  expect(listed()).toEqual([]);
  expect(readdirSync(trash)).toEqual(["prd.md.eqnx-pointer.json"]);
});

test("refuses the task's state.md, but not a stray one elsewhere", () => {
  add(join(docsDir, "spec.md"));
  for (const args of [["state.md"], ["state.md", "--delete-file"]]) {
    const result = remove(...args);
    expect(result).toMatchObject({ exitCode: 1 });
    expect(result.stderr).toContain("EQNX manages");
  }
  expect(existsSync(join(docsDir, "state.md"))).toBe(true);

  rmSync(add(join(repo, "state.md")));
  expect(remove("state.md")).toMatchObject({ exitCode: 0 });
  expect(listed()).toEqual([join(docsDir, "spec.md")]);
});

test("reports a path that is not a doc, an unknown task and bad arguments", () => {
  writeFileSync(join(repo, "README.md"), "# Repo\n");
  const result = remove("README.md");
  expect(result).toMatchObject({ exitCode: 1 });
  expect(result.stderr).toContain("README.md");
  expect(existsSync(join(docsDir, "state.md"))).toBe(false);

  expect(taskRemoveDocOperation(["missing", "x.md"], ctx())).toMatchObject({
    exitCode: 1,
    stderr: "Task not found: missing\n",
  });
  expect(remove()).toMatchObject({ exitCode: 2 });
  expect(remove("a.md", "b.md")).toMatchObject({ exitCode: 2 });
  expect(remove("a.md", "--force").stderr).toContain("Unknown option: --force");
  expect(taskRemoveDocOperation(["--help"], ctx()).stdout).toContain(
    "eqnx task remove-doc <ref> <path> [--delete-file]",
  );
  expect(triggerSync).not.toHaveBeenCalled();
});
