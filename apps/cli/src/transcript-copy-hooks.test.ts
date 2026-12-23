import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { runTraceCli } from "./trace.ts";

let home: string;
let repo: string;
let env: Record<string, string>;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "trace-keep-"));
  repo = join(home, "repo");
  mkdirSync(join(repo, ".git"), { recursive: true });
  env = { HOME: home, TRACE_DB: join(home, "trace.sqlite") };
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

function run(args: string[], stdin = "") {
  return runTraceCli(args, env, repo, stdin);
}

function recordSession(id: string, text: string, task?: string): string {
  const path = join(repo, `${id}.jsonl`);
  const message = { role: "user", content: text };
  writeFileSync(path, `${JSON.stringify({ type: "user", message })}\n`);
  run(["session", "register", "--id", id, "--transcript", path, "--tool", "claude"]);
  if (task) run(["session", "assign", id, task]);
  return path;
}

function hook(event: "SessionStart" | "Stop", id: string, path: string) {
  return run(
    ["hook", event === "Stop" ? "stop" : "session-start"],
    JSON.stringify({
      hook_event_name: event,
      session_id: id,
      transcript_path: path,
      cwd: repo,
      // Copying must happen on the turn that follows a block, too.
      ...(event === "Stop" ? { stop_hook_active: true } : {}),
    }),
  );
}

test("re-entry still reads a bound session after its transcript is cleaned up", () => {
  const task = run(["task", "create", "Checkout flow"]).stdout.trim();
  const path = recordSession("prior", "Rework the wizard", task);
  expect(hook("Stop", "prior", path)).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  rmSync(path);

  expect(run(["session", "tail", "prior"]).stdout).toBe("user: Rework the wizard\n");
  const manifest = run(["skill", "re-enter", "checkout-flow"]).stdout;
  expect(manifest).toContain("`eqnx session tail prior` reads EQNX's copy");
  expect(manifest).not.toContain("not on this machine");
});

test("a session start catches up on bound sessions and leaves unbound ones alone", () => {
  const task = run(["task", "create", "Checkout flow"]).stdout.trim();
  const bound = recordSession("bound", "Older work", task);
  const unbound = recordSession("unbound", "Just chatting");
  const current = recordSession("current", "New session");
  expect(hook("SessionStart", "current", current).exitCode).toBe(0);
  rmSync(bound);
  rmSync(unbound);

  expect(run(["session", "tail", "bound"]).stdout).toBe("user: Older work\n");
  expect(run(["session", "tail", "unbound"]).exitCode).toBe(1);
  expect(existsSync(join(home, "hook-errors.log"))).toBe(false);
  expect(readFileSync(current, "utf8")).toContain("New session");
});

test("no hook keeps a conversation once keep-conversations is off", () => {
  const task = run(["task", "create", "Checkout flow"]).stdout.trim();
  run(["config", "set", "keep-conversations", "false"]);
  const path = recordSession("private", "Do not keep this", task);
  expect(hook("Stop", "private", path).exitCode).toBe(0);
  expect(hook("SessionStart", "private", path).exitCode).toBe(0);
  expect(existsSync(join(home, "transcripts"))).toBe(false);
});
