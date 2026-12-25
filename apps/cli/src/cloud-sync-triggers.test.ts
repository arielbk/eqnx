import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openTraceStore, resolveTaskDocsDir } from "@trace/core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runSyncCommand } from "./commands/sync.ts";
import { FakeCloud } from "./fake-sync-server.ts";
import {
  machine,
  signInDirectly,
  type Machine,
} from "./second-machine-fixtures.ts";
import { runTraceCliAsync } from "./trace.ts";

/**
 * When an agent's session syncs, driven through the real commands and hooks.
 * Starting the background process is stubbed: that it was asked for is what a
 * push trigger promises, and what it then sends is tested elsewhere.
 */
const spawn = vi.hoisted(() => vi.fn(() => ({ on: () => {}, unref: () => {} })));
vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  spawn,
}));

const CHAT = { kind: "chat", label: "Claude" } as const;
const CONFLICT = "spec.eqnx-cloud-conflict.md";

let root: string;
let project: string;
let cloud: FakeCloud;
let laptop: Machine;
let task: { id: string; slug: string };

const docPath = (name: string) =>
  join(resolveTaskDocsDir(laptop.db, task.slug), name);

const run = (
  argv: string[],
  options: {
    stdin?: string;
    fetch?: typeof globalThis.fetch;
    env?: Machine["env"];
  } = {},
) =>
  runTraceCliAsync(
    argv,
    { ...laptop.env, ...options.env },
    project,
    options.stdin ?? "",
    { fetch: options.fetch ?? cloud.fetch },
  );

function hook(event: "SessionStart" | "Stop"): string {
  return JSON.stringify({
    session_id: "live",
    transcript_path: join(project, "live.jsonl"),
    hook_event_name: event,
    cwd: project,
  });
}

const startSession = (fetch?: typeof globalThis.fetch) =>
  run(["hook", "session-start"], { stdin: hook("SessionStart"), fetch });

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "eqnx-triggers-"));
  project = join(root, "project");
  mkdirSync(join(project, ".git"), { recursive: true });
  cloud = new FakeCloud({ token: "token", user: { id: "user" } });
  laptop = machine(root, "laptop", cloud.url);
  signInDirectly(laptop, "token");
  const store = openTraceStore(laptop.db);
  task = store.createTask("Checkout", project);
  store.registerSession({
    id: "live",
    transcriptPath: join(project, "live.jsonl"),
    tool: "claude",
  });
  store.assignSession("live", task.id);
  store.close();
  mkdirSync(resolveTaskDocsDir(laptop.db, task.slug), { recursive: true });
  writeFileSync(docPath("spec.md"), "v1");
  expect(
    await runSyncCommand(laptop.env, { fetch: cloud.fetch }),
  ).toMatchObject({ exitCode: 0 });
  spawn.mockClear();
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

const fromChat = (content: string) =>
  cloud.sync.write(CHAT, { taskId: task.id, path: "spec.md", content });

test("a session starts with what changed elsewhere, and has nothing to send back", async () => {
  fromChat("v2");
  const result = await startSession();
  expect(result).toMatchObject({ exitCode: 0, stderr: "" });
  expect(result.stdout).toBe("✓ EQNX tracking: Checkout\n");
  expect(readFileSync(docPath("spec.md"), "utf8")).toBe("v2");
  expect(spawn).not.toHaveBeenCalled();
});

test("a session start sends what an earlier session left behind", async () => {
  writeFileSync(docPath("plan.md"), "# Plan");
  await startSession();
  expect(spawn).toHaveBeenCalledOnce();
});

test("re-entry reads the newest docs", async () => {
  cloud.sync.write(CHAT, {
    taskId: task.id,
    path: "from-chat.md",
    content: "# From chat",
  });
  const result = await run(["skill", "re-enter", task.slug]);
  expect(result.stdout).toContain(docPath("from-chat.md"));
});

test("a task started in chat can be picked up here, and joins this project", async () => {
  cloud.sync.addTask({ id: "chat-task", title: "Started in chat" });
  const result = await run(["skill", "re-enter", "chat-task"], {
    env: {
      CLAUDE_CODE_SESSION_ID: "live",
      CLAUDE_TRANSCRIPT_PATH: join(project, "live.jsonl"),
    },
  });
  expect(result.exitCode).toBe(0);
  const store = openTraceStore(laptop.db);
  expect(store.getTask("chat-task")?.projectRoot).toBe(project);
  store.close();
});

test("commands in quick succession do not each ask the server", async () => {
  await startSession();
  cloud.sync.requests.length = 0;
  await run(["task", "list"]);
  expect(cloud.sync.requests).toEqual([]);
});

test.each([
  [
    "offline",
    async () => {
      throw new TypeError("fetch failed");
    },
  ],
  ["refused", async () => new Response("", { status: 500 })],
  ["given nonsense", async () => new Response("<html>")],
])("a session that is %s starts as usual, and quietly", async (_, fetch) => {
  const result = await startSession(fetch as typeof globalThis.fetch);
  expect(result).toMatchObject({
    exitCode: 0,
    stdout: "✓ EQNX tracking: Checkout\n",
    stderr: "",
  });
});

test("a server that never answers costs a session about two seconds", async () => {
  const started = Date.now();
  // Ignores its signal, as a stuck name lookup does.
  const result = await startSession(() => new Promise(() => {}));
  expect(Date.now() - started).toBeLessThan(4_000);
  expect(result.stdout).toContain("EQNX tracking");
  // The store is free again for the next sync.
  expect(
    await runSyncCommand(laptop.env, { fetch: cloud.fetch, lockWaitMs: 0 }),
  ).toMatchObject({ exitCode: 0 });
});

test("the agent is told about a conflict until its file is gone", async () => {
  writeFileSync(docPath("spec.md"), "mine");
  fromChat("theirs");
  const told = await startSession();
  expect(told.stdout).toContain(docPath("spec.md"));
  expect(told.stdout).toContain(docPath(CONFLICT));
  expect(told.stdout).toContain("delete the cloudVersion file");

  const reentry = await run(["skill", "re-enter", task.slug]);
  expect(reentry.stdout).toContain(`cloudVersion: ${docPath(CONFLICT)}`);
  // Only as a conflict, never as one of the task's docs.
  expect(reentry.stdout.split(CONFLICT)).toHaveLength(2);

  rmSync(docPath(CONFLICT));
  expect((await startSession()).stdout).not.toContain("docConflicts");
});

test("a doc removed elsewhere while it was edited here is a question for the user", async () => {
  writeFileSync(docPath("spec.md"), "mine");
  cloud.sync.write(CHAT, { taskId: task.id, path: "spec.md", removed: true });
  expect((await startSession()).stdout).toContain(
    `removedInCloud: ${docPath(CONFLICT)}`,
  );
});

test("a turn that changed nothing ends without a sync", async () => {
  await startSession();
  spawn.mockClear();
  await run(["hook", "stop"], { stdin: hook("Stop") });
  expect(spawn).not.toHaveBeenCalled();
});

test("a turn sent back to write state.md is not over; the one after it syncs", async () => {
  writeFileSync(docPath("plan.md"), "# Plan");
  const blocked = await run(["hook", "stop"], { stdin: hook("Stop") });
  expect(blocked.stdout).toContain('"decision":"block"');
  expect(spawn).not.toHaveBeenCalled();

  const over = await run(["hook", "stop"], {
    stdin: JSON.stringify({ ...JSON.parse(hook("Stop")), stop_hook_active: true }),
  });
  expect(over.stdout).toBe("");
  expect(spawn).toHaveBeenCalledOnce();
});

test("kept conversations never reach the server", async () => {
  writeFileSync(
    join(project, "live.jsonl"),
    `${JSON.stringify({ type: "user", message: { role: "user", content: "a private remark" } })}\n`,
  );
  await startSession();
  await run(["hook", "stop"], { stdin: hook("Stop") });
  await runSyncCommand(laptop.env, { fetch: cloud.fetch });
  expect(cloud.stored).not.toContain("a private remark");
});

test("a signed-out machine contacts nobody", async () => {
  rmSync(join(laptop.home, ".trace", "auth.json"));
  cloud.sync.requests.length = 0;
  await startSession();
  await run(["hook", "stop"], { stdin: hook("Stop") });
  expect(cloud.sync.requests).toEqual([]);
  expect(spawn).not.toHaveBeenCalled();
});
