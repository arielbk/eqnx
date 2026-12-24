import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { setupOperation } from "./setup-operations.ts";

const CLI_PATH = "/opt/global/bin/trace";
const EVENTS = ["SessionStart", "SubagentStop", "Stop"] as const;

type Hook = { type: string; command: string; timeout?: number };
type Entry = { matcher?: string; hooks: Hook[] };
type Settings = { hooks?: Record<string, Entry[]> };

let home: string;
let settingsPath: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "trace-shared-hooks-"));
  settingsPath = join(home, ".claude", "settings.json");
});

afterEach(() => rmSync(home, { recursive: true, force: true }));

function run(
  args: string[] = [],
  { cliPath = CLI_PATH, platform }: { cliPath?: string; platform?: NodeJS.Platform } = {},
) {
  const result = setupOperation([...args, "--tool", "claude", "--yes"], {
    env: { HOME: home, TRACE_CLI_PATH: cliPath },
    cwd: home,
    stdin: "",
    platform,
  });
  expect(result.stderr).toBe("");
  expect(result.exitCode).toBe(0);
}

function readSettings(): Settings {
  return JSON.parse(readFileSync(settingsPath, "utf8"));
}

function edit(change: (hooks: Record<string, Entry[]>) => void): void {
  const settings = readSettings();
  change(settings.hooks!);
  writeFileSync(settingsPath, `${JSON.stringify(settings, null, 2)}\n`);
}

const foreign = (event: string): Entry => ({
  matcher: "startup",
  hooks: [{ type: "command", command: `other-tool ${event}`, timeout: 5 }],
});

test("reconciling keeps other tools' hooks on the events EQNX uses, in order", () => {
  run();
  edit((hooks) => {
    for (const event of EVENTS) {
      hooks[event] = [foreign(`${event} before`), ...hooks[event]!, foreign(`${event} after`)];
    }
  });
  const before = readFileSync(settingsPath, "utf8");

  run();

  expect(readFileSync(settingsPath, "utf8")).toBe(before);
});

test("reconciling replaces EQNX's hooks when the CLI path changes", () => {
  run();
  edit((hooks) => {
    for (const event of EVENTS) hooks[event]!.push(foreign(event));
  });

  run([], { cliPath: "/opt/new node/bin/trace" });

  const { hooks } = readSettings();
  for (const event of EVENTS) {
    expect(hooks![event]).toHaveLength(2);
    expect(hooks![event]![0]!.hooks[0]!.command).toContain("'/opt/new node/bin/trace' hook ");
    expect(hooks![event]![1]).toEqual(foreign(event));
  }
});

test("a hook sharing an entry with EQNX's survives reconciling and removal", () => {
  run();
  const mine = { type: "command", command: "other-tool stop" };
  edit((hooks) => hooks.Stop![0]!.hooks.push(mine));

  run();
  const once = readFileSync(settingsPath, "utf8");
  expect(readSettings().hooks!.Stop!.flatMap((entry) => entry.hooks)).toEqual([
    { type: "command", command: `${CLI_PATH} hook stop` },
    mine,
  ]);
  run();
  expect(readFileSync(settingsPath, "utf8")).toBe(once);

  run(["--remove"]);
  expect(readSettings().hooks).toEqual({ Stop: [{ hooks: [mine] }] });
});

test("removal deletes only EQNX's hooks from shared events", () => {
  run();
  edit((hooks) => hooks.SessionStart!.push(foreign("SessionStart")));

  run(["--remove"]);

  expect(readSettings().hooks).toEqual({ SessionStart: [foreign("SessionStart")] });
});

test("Windows hooks run through Node are recognised as EQNX's", () => {
  const windows = {
    cliPath: "C:\\Program Files\\npm\\trace.js",
    platform: "win32" as const,
  };
  run([], windows);
  edit((hooks) => {
    hooks.Stop!.push(foreign("Stop"));
    // Installed by a Node binary that has since moved.
    hooks.Stop![0]!.hooks[0]!.command =
      `"C:\\Program Files\\old\\node.exe" "${windows.cliPath}" hook stop`;
  });

  run([], windows);
  expect(readSettings().hooks!.Stop).toHaveLength(2);
  expect(readSettings().hooks!.Stop![1]).toEqual(foreign("Stop"));

  run(["--remove"], windows);
  expect(readSettings().hooks).toEqual({ Stop: [foreign("Stop")] });
});
