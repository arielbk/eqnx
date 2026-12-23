import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  discoverClaudeCodeSubagentSessions,
  openTraceStore,
  registerCodexSubagentSpawn,
  taskRefFromPrompt,
} from "./index.ts";
import type { TaskStore } from "./types.ts";

const PARENT = "parent-session";
let dir: string;
let store: TaskStore;
let subagentsDir: string;
let parentEvents: object[];

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "trace-subagent-task-")));
  subagentsDir = join(dir, PARENT, "subagents");
  mkdirSync(subagentsDir, { recursive: true });
  parentEvents = [];
  store = openTraceStore(join(dir, "trace.sqlite"));
  store.registerSession({
    id: PARENT,
    transcriptPath: join(dir, `${PARENT}.jsonl`),
    tool: "claude",
  });
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

function spawn(
  agentId: string,
  prompt: string,
  options: { meta?: object; recorded?: boolean } = {},
): void {
  if (options.recorded !== false) {
    parentEvents.push({
      type: "assistant",
      message: {
        content: [
          {
            type: "tool_use",
            id: `toolu_${agentId}`,
            name: "Agent",
            input: { prompt },
          },
        ],
      },
    });
  }
  writeFileSync(
    join(dir, `${PARENT}.jsonl`),
    parentEvents.map((event) => JSON.stringify(event)).join("\n"),
  );
  writeFileSync(
    join(subagentsDir, `agent-${agentId}.jsonl`),
    JSON.stringify({
      type: "user",
      sessionId: PARENT,
      message: { role: "user", content: prompt },
    }),
  );
  writeFileSync(
    join(subagentsDir, `agent-${agentId}.meta.json`),
    JSON.stringify({ toolUseId: `toolu_${agentId}`, ...options.meta }),
  );
}

function discover(finishedAgentId?: string): Record<string, string | null> {
  const sessions = discoverClaudeCodeSubagentSessions({
    store,
    parentSessionId: PARENT,
    finishedAgentId,
  });
  return Object.fromEntries(sessions.map((s) => [s.agentId, s.taskId]));
}

test("reads a task line only when it stands alone", () => {
  expect(taskRefFromPrompt("Do it.\n\nEQNX task: fix-login\n")).toBe(
    "fix-login",
  );
  expect(taskRefFromPrompt("- **EQNX task:** `fix-login`")).toBe("fix-login");
  expect(taskRefFromPrompt("EQNX task: <slug>")).toBeNull();
  expect(taskRefFromPrompt("Add an EQNX task: line to prompts")).toBeNull();
  expect(taskRefFromPrompt("EQNX task: fix the login page")).toBeNull();
  expect(taskRefFromPrompt(null)).toBeNull();
});

test("an unbound session's subagents each land on the task they were given", () => {
  const one = store.createTask("Task one");
  const two = store.createTask("Task two");
  spawn("a1", `Work.\nEQNX task: ${one.slug}`);
  spawn("a2", `Work.\nEQNX task: ${two.slug}`);
  spawn("a3", "Just look something up");

  expect(discover()).toEqual({ a1: one.id, a2: two.id, a3: null });
  expect(store.getSession(PARENT)?.taskId).toBeNull();
});

test("a named task beats the parent's, across rescans and parent re-binds", () => {
  const parentTask = store.createTask("Parent task");
  const nextTask = store.createTask("Next task");
  const named = store.createTask("Named task");
  store.assignSession(PARENT, parentTask.id);
  spawn("a1", `EQNX task: ${named.slug}`);
  spawn("a2", "No line");
  spawn("a3", "EQNX task: no-such-task");

  const expected = { a1: named.id, a2: parentTask.id, a3: parentTask.id };
  expect(discover()).toEqual(expected);
  expect(discover()).toEqual(expected);

  store.assignSession(PARENT, nextTask.id);
  expect(discover()).toEqual({
    a1: named.id,
    a2: nextTask.id,
    a3: nextTask.id,
  });
});

test("a rescan leaves a hand-assigned subagent where it was put", () => {
  const parentTask = store.createTask("Parent task");
  const chosen = store.createTask("Chosen task");
  store.assignSession(PARENT, parentTask.id);
  spawn("a1", "No line");
  discover();
  store.assignSession(`${PARENT}:subagent:a1`, chosen.id);

  expect(discover()).toEqual({ a1: chosen.id });
});

test("without a spawn record the opening message counts, except for a fork", () => {
  const named = store.createTask("Named task");
  const line = `EQNX task: ${named.slug}`;
  spawn("nested", line, { recorded: false });
  // A fork opens with the parent's conversation, which may quote a line
  // meant for a sibling.
  spawn("fork", line, { recorded: false, meta: { agentType: "fork" } });

  expect(discover()).toEqual({ nested: named.id, fork: null });
});

test("records the worktree branch only for a subagent on its own task", () => {
  const repo = join(dir, "repo");
  mkdirSync(repo);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo });
  git("init", "-q", "-b", "first");
  const parentTask = store.createTask("Parent task");
  const named = store.createTask("Named task");
  store.assignSession(PARENT, parentTask.id);
  const meta = { worktreePath: repo };
  spawn("own", `EQNX task: ${named.slug}`, { meta });
  spawn("shared", "No line", { meta });

  const branch = (id: string) =>
    store.getSession(`${PARENT}:subagent:${id}`)?.gitBranch ?? null;
  discover();
  expect([branch("own"), branch("shared")]).toEqual(["first", null]);

  // It cut its real branch after a sibling's stop had already sampled it.
  git("checkout", "-q", "-b", "second");
  discover("own");
  expect(branch("own")).toBe("second");
});

test("a Codex spawn's prompt names the task", () => {
  const named = store.createTask("Named task");
  const parent = store.registerSession({
    id: "codex-parent",
    transcriptPath: join(dir, "codex-parent.jsonl"),
    tool: "codex",
  });
  const child = registerCodexSubagentSpawn(
    store,
    parent,
    {
      threadId: "codex-child",
      role: null,
      nickname: null,
      prompt: `EQNX task: ${named.slug}`,
    },
    dir,
  );
  expect(child.taskId).toBe(named.id);
});
