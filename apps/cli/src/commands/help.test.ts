import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CommandDef } from "citty";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { buildTraceCittyRoot } from "../trace-citty.ts";
import { runTraceCli, runTraceCliAsync } from "../trace.ts";

let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "eqnx-help-"));
  vi.stubGlobal("fetch", () => {
    throw new Error("help must not reach the network");
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(home, { recursive: true, force: true });
});

// Dispatched ahead of the command tree, so the tree does not list them.
const ASYNC_COMMANDS = [
  "update",
  "board",
  "pair",
  "connection",
  "login",
  "logout",
  "whoami",
  "sync",
];

function treeCommands(command: CommandDef, path: string[] = []): string[] {
  const children = command.subCommands as Record<string, CommandDef> | undefined;
  if (!children) return [path.join(" ")];
  return Object.entries(children).flatMap(([name, child]) =>
    treeCommands(child, [...path, name]),
  );
}

const COMMANDS = [
  ...treeCommands(buildTraceCittyRoot({}, "/", "")),
  ...ASYNC_COMMANDS,
];

function run(argv: string[]) {
  return runTraceCliAsync(argv, { HOME: home }, home, "", {
    interactive: true,
    humanReadable: true,
    createPrompt: () => {
      throw new Error("help must not prompt");
    },
  });
}

test.each(COMMANDS)("`eqnx %s --help` shows usage and does nothing", async (command) => {
  for (const flag of ["--help", "-h"]) {
    const result = await run([...command.split(" "), flag]);
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout).toContain(`Usage: eqnx ${command}`);
  }
  expect(readdirSync(home)).toEqual([]);
});

test.each([
  ["setup", "--yes", "--help"],
  ["setup", "--remove", "--yes", "--help"],
  ["setup", "--tool", "claude", "--yes", "-h"],
  ["update", "--yes", "--help"],
  ["connection", "install", "--help"],
  ["task", "create", "A title", "--help"],
])("a help flag after other arguments still only shows usage: %s %s %s", async (...argv) => {
  const result = await run(argv);

  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain(`Usage: eqnx ${argv[0]}`);
  expect(readdirSync(home)).toEqual([]);
});

test("help on a command group lists its commands", async () => {
  const result = await run(["task", "--help"]);

  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain("Usage: eqnx task <create|update|");
});

test("help on an unknown command is still an error", () => {
  expect(runTraceCli(["nope", "--help"], { HOME: home }, home).exitCode).toBe(2);
});
