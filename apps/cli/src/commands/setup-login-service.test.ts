import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  fakeLaunchd,
  installedCli,
  loginServicePath,
  writeLoginService,
} from "../login-service-fixtures.ts";
import { interactiveSetupOperation } from "./setup-interactive.ts";
import { setupOperation } from "./setup-operations.ts";
import type { SetupPrompt } from "./setup-prompt.ts";

let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "eqnx-setup-service-"));
});

afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

function setup(args: string[], launchd = fakeLaunchd({ running: [installedCli] })) {
  return setupOperation(args, {
    env: { HOME: home, TRACE_CLI_PATH: "/opt/global/bin/eqnx" },
    cwd: home,
    stdin: "",
    platform: "darwin",
    service: launchd.dependencies,
  });
}

const codex = () => ["--target", `codex=${join(home, "codex")}`];

test.each([
  ["installing", () => [...codex(), "--yes"]],
  ["refreshing what is registered", () => ["--registered", "--yes"]],
  ["removing EQNX", () => ["--remove", "--yes"]],
])("%s removes the login service and says so once", (_, args) => {
  writeLoginService(home);
  const launchd = fakeLaunchd({ running: [installedCli] });

  const result = setup(args(), launchd);

  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain("Removed the background service");
  expect(launchd.isLoaded()).toBe(false);
  expect(existsSync(loginServicePath(home))).toBe(false);
  expect(setup(args(), launchd).stdout).not.toContain("background service");
});

test.each([
  ["installing", codex],
  ["removing", () => ["--remove"]],
])("a preview of %s leaves the login service alone", (_, args) => {
  writeLoginService(home);
  const launchd = fakeLaunchd({ running: [installedCli] });

  setup(args(), launchd);

  expect(launchd.verbs()).toEqual([]);
  expect(existsSync(loginServicePath(home))).toBe(true);
});

test("a setup refused by its guardrails leaves the login service alone", () => {
  writeLoginService(home);
  const launchd = fakeLaunchd({ running: [installedCli] });
  const claude = join(home, ".claude");
  mkdirSync(join(claude, "skills", "eqnx"), { recursive: true });
  writeFileSync(join(claude, "skills", "eqnx", "SKILL.md"), "mine\n");

  expect(setup(["--target", `claude=${claude}`, "--yes"], launchd).exitCode).not.toBe(0);
  expect(launchd.verbs()).toEqual([]);
});

test("a login service launchd will not stop does not fail setup", () => {
  writeLoginService(home);

  const result = setup(
    [...codex(), "--yes"],
    fakeLaunchd({ running: [installedCli], refusesToStop: true }),
  );

  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain("launchctl bootout");
  expect(existsSync(join(home, "codex", "skills", "eqnx", "SKILL.md"))).toBe(true);
});

test.each([
  [true, "removes"],
  [false, "keeps"],
])("answering %s in the terminal %s the login service", async (yes) => {
  writeLoginService(home);
  mkdirSync(join(home, ".codex"));
  const launchd = fakeLaunchd({ running: [installedCli] });
  const prompt: SetupPrompt = {
    selectTargets: async ({ initialValues }) => ({ cancelled: false, value: initialValues }),
    confirm: async () => ({ cancelled: false, value: yes }),
    note() {},
    warn() {},
  };

  await interactiveSetupOperation(
    {
      env: { HOME: home, TRACE_CLI_PATH: "/opt/global/bin/eqnx" },
      cwd: home,
      stdin: "",
      service: launchd.dependencies,
    },
    prompt,
  );

  expect(launchd.isLoaded()).toBe(!yes);
});
