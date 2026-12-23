import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { setupOperation } from "./setup-operations.ts";
import { interactiveSetupOperation } from "./setup-interactive.ts";
import type { SetupPrompt } from "./setup-prompt.ts";

const CLI_PATH = "/opt/global/bin/eqnx";

let home: string;
let root: string;
let mod: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "eqnx-setup-label-"));
  // A custom config root, since that is where the label was least certain.
  root = join(home, ".claude-work");
  mod = join(root, "skills", "eqnx-label");
  mkdirSync(root);
});

afterEach(() => rmSync(home, { recursive: true, force: true }));

function context() {
  return {
    env: { HOME: home, TRACE_CLI_PATH: CLI_PATH, CLAUDE_CONFIG_DIR: root },
    cwd: home,
    stdin: "",
  };
}

const setup = (...args: string[]) => setupOperation(args, context());

function claudeRecord(): { mods?: string[]; skills: string[] } {
  const path = join(home, ".trace", "integrations.json");
  return JSON.parse(readFileSync(path, "utf8")).targets[0];
}

test("setup leaves the label out unless it is asked for", () => {
  const result = setup("--tool", "claude", "--yes");

  expect(result.exitCode).toBe(0);
  expect(result.stdout).not.toContain("footer label");
  expect(existsSync(mod)).toBe(false);
  expect(claudeRecord()).not.toHaveProperty("mods");
});

test("--label installs the mod with the CLI's absolute path", () => {
  const result = setup("--tool", "claude", "--label", "--yes");

  expect(result.stdout).toContain("footer label: current task");
  expect(existsSync(join(mod, ".claude-plugin", "plugin.json"))).toBe(true);
  expect(existsSync(join(mod, "hooks", "register.tsx"))).toBe(true);
  expect(existsSync(join(mod, "tests"))).toBe(false);
  expect(readFileSync(join(mod, "hooks", "cli.ts"), "utf8")).toContain(
    `["${CLI_PATH}"]`,
  );
  expect(claudeRecord().mods).toEqual(["eqnx-label"]);
  expect(claudeRecord().skills).not.toContain("eqnx-label");
});

test("--label without --yes only shows the plan", () => {
  expect(setup("--tool", "claude", "--label").stdout).toContain("footer label");
  expect(existsSync(mod)).toBe(false);
});

test("an update refreshes the label and keeps the choice", () => {
  setup("--tool", "claude", "--label", "--yes");
  writeFileSync(join(mod, "hooks", "register.tsx"), "old");

  expect(setup("--registered", "--yes").exitCode).toBe(0);
  expect(readFileSync(join(mod, "hooks", "register.tsx"), "utf8")).toContain(
    "SessionMode",
  );
  expect(claudeRecord().mods).toEqual(["eqnx-label"]);
});

test("--no-label takes out the label and nothing else", () => {
  setup("--tool", "claude", "--label", "--yes");
  const result = setup("--tool", "claude", "--no-label", "--yes");

  expect(result.stdout).toContain("removes footer label");
  expect(existsSync(mod)).toBe(false);
  expect(existsSync(join(root, "skills", "eqnx", "SKILL.md"))).toBe(true);
  expect(claudeRecord()).not.toHaveProperty("mods");
});

test("removing EQNX removes the label", () => {
  setup("--tool", "claude", "--label", "--yes");
  const result = setup("--remove", "--yes");

  expect(result.stdout).toContain("footer label");
  expect(existsSync(mod)).toBe(false);
});

test("a folder EQNX did not install is left alone", () => {
  mkdirSync(mod, { recursive: true });
  writeFileSync(join(mod, "mine.txt"), "mine");

  const result = setup("--tool", "claude", "--label", "--yes");
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain("Unowned mod directory");

  // Not asking for the label must not touch it either.
  expect(setup("--tool", "claude", "--yes").exitCode).toBe(0);
  expect(readFileSync(join(mod, "mine.txt"), "utf8")).toBe("mine");
});

test("--label refuses a tool that cannot show it", () => {
  const result = setup("--tool", "codex", "--label", "--yes");
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain("Claude Code only");
});

/** Answers the label question; undefined takes its default, like Enter. */
function prompt(answer?: boolean) {
  const questions: { message: string; initialValue?: boolean }[] = [];
  const fake: SetupPrompt = {
    async selectTargets({ initialValues }) {
      return { cancelled: false, value: initialValues };
    },
    async serverUrl() {
      return { cancelled: false, value: "" };
    },
    async confirm(request) {
      if (!request.message.includes("footer")) {
        return { cancelled: false, value: true };
      }
      questions.push(request);
      return {
        cancelled: false,
        value: answer ?? request.initialValue ?? true,
      };
    },
    note() {},
    warn() {},
  };
  return { fake, questions };
}

test("interactive setup asks, and Enter means no", async () => {
  const { fake, questions } = prompt();
  await interactiveSetupOperation(context(), fake);

  expect(questions).toHaveLength(1);
  expect(questions[0]?.initialValue).toBe(false);
  expect(existsSync(mod)).toBe(false);
});

test("interactive setup installs on yes, and Enter then keeps it", async () => {
  await interactiveSetupOperation(context(), prompt(true).fake);
  expect(existsSync(mod)).toBe(true);

  const again = prompt();
  await interactiveSetupOperation(context(), again.fake);
  expect(again.questions[0]?.initialValue).toBe(true);
  expect(existsSync(mod)).toBe(true);
});

test("interactive setup does not ask when Claude Code is not selected", async () => {
  rmSync(root, { recursive: true });
  mkdirSync(join(home, ".codex"));
  const { fake, questions } = prompt();
  const ctx = context();
  await interactiveSetupOperation(
    { ...ctx, env: { HOME: home, TRACE_CLI_PATH: CLI_PATH } as typeof ctx.env },
    fake,
  );
  expect(questions).toHaveLength(0);
});
