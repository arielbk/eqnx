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
import { expect, test } from "vitest";
import { setupOperation } from "./setup-operations.ts";

const CLI_PATH = "/opt/global/bin/trace";

function tempDir(prefix: string): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test("ordinary Codex setup reconciles every registered root", () => {
  const { dir, cleanup } = tempDir("trace-reconcile-codex-");
  try {
    const rootA = join(dir, "codex-a");
    const rootB = join(dir, "codex-b");
    const env = { HOME: dir, TRACE_CLI_PATH: CLI_PATH };
    const ctx = { env, cwd: dir, stdin: "" };

    expect(
      setupOperation(["--target", `codex=${rootA}`, "--yes"], ctx).exitCode,
    ).toBe(0);
    expect(
      setupOperation(["--target", `codex=${rootB}`, "--yes"], ctx).exitCode,
    ).toBe(0);

    const secondRootSkill = join(rootB, "skills", "board", "SKILL.md");
    rmSync(secondRootSkill);

    const result = setupOperation(["--tool", "codex", "--yes"], {
      env: { ...env, CODEX_HOME: rootA },
      cwd: dir,
      stdin: "",
    });

    expect(result.exitCode).toBe(0);
    expect(existsSync(secondRootSkill)).toBe(true);
  } finally {
    cleanup();
  }
});

test("reconciliation preflights every target before mutating any target", () => {
  const { dir, cleanup } = tempDir("trace-reconcile-preflight-");
  try {
    const rootA = join(dir, "claude-a");
    const rootB = join(dir, "claude-b");
    const env = { HOME: dir, TRACE_CLI_PATH: CLI_PATH };
    const ctx = { env, cwd: dir, stdin: "" };

    expect(
      setupOperation(["--target", `claude=${rootA}`, "--yes"], ctx).exitCode,
    ).toBe(0);
    expect(
      setupOperation(["--target", `claude=${rootB}`, "--yes"], ctx).exitCode,
    ).toBe(0);

    const firstRootSkill = join(rootA, "skills", "board", "SKILL.md");
    rmSync(firstRootSkill);

    const secondRootSettings = join(rootB, "settings.json");
    const settings = JSON.parse(readFileSync(secondRootSettings, "utf8"));
    settings.plugins = ["@arielbk/trace"];
    writeFileSync(secondRootSettings, `${JSON.stringify(settings, null, 2)}\n`);

    const result = setupOperation(["--tool", "claude", "--yes"], {
      env: { ...env, CLAUDE_CONFIG_DIR: rootA },
      cwd: dir,
      stdin: "",
    });

    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain("@arielbk/trace");
    expect(existsSync(firstRootSkill)).toBe(false);
  } finally {
    cleanup();
  }
});

test("reconciliation removes obsolete files from EQNX-owned skills", () => {
  const { dir, cleanup } = tempDir("trace-reconcile-obsolete-");
  try {
    const codexRoot = join(dir, ".codex");
    const env = { HOME: dir, TRACE_CLI_PATH: CLI_PATH };
    const ctx = { env, cwd: dir, stdin: "" };

    expect(setupOperation(["--tool", "codex", "--yes"], ctx).exitCode).toBe(0);

    const obsoletePackagedFile = join(
      codexRoot,
      "skills",
      "eqnx",
      "resources",
      "obsolete.md",
    );
    writeFileSync(obsoletePackagedFile, "content from a previous package version\n");

    const result = setupOperation(["--tool", "codex", "--yes"], ctx);

    expect(result.exitCode).toBe(0);
    expect(existsSync(obsoletePackagedFile)).toBe(false);
  } finally {
    cleanup();
  }
});

test("setup --registered reconciles every target in the registry", () => {
  const { dir, cleanup } = tempDir("trace-reconcile-registered-");
  try {
    const claudeRoot = join(dir, "claude");
    const codexRoot = join(dir, "codex");
    const env = { HOME: dir, TRACE_CLI_PATH: CLI_PATH };
    const ctx = { env, cwd: dir, stdin: "" };

    expect(
      setupOperation(["--target", `claude=${claudeRoot}`, "--yes"], ctx)
        .exitCode,
    ).toBe(0);
    expect(
      setupOperation(["--target", `codex=${codexRoot}`, "--yes"], ctx)
        .exitCode,
    ).toBe(0);

    const claudeSkill = join(claudeRoot, "skills", "board", "SKILL.md");
    const codexSkill = join(codexRoot, "skills", "board", "SKILL.md");
    rmSync(claudeSkill);
    rmSync(codexSkill);

    const result = setupOperation(["--registered", "--yes"], ctx);

    expect(result.exitCode).toBe(0);
    expect(existsSync(claudeSkill)).toBe(true);
    expect(existsSync(codexSkill)).toBe(true);
  } finally {
    cleanup();
  }
});

test("setup --registered forgets a root that was deleted instead of recreating it", () => {
  const { dir, cleanup } = tempDir("trace-reconcile-missing-");
  try {
    const keptRoot = join(dir, "claude");
    const goneRoot = join(dir, "sandbox");
    const registryPath = join(dir, ".trace", "integrations.json");
    const ctx = {
      env: { HOME: dir, TRACE_CLI_PATH: CLI_PATH },
      cwd: dir,
      stdin: "",
    };
    setupOperation(["--target", `claude=${keptRoot}`, "--yes"], ctx);
    setupOperation(["--target", `codex=${goneRoot}`, "--yes"], ctx);
    rmSync(goneRoot, { recursive: true });

    const preview = setupOperation(["--registered"], ctx);
    expect(preview.stdout).toContain(`Will forget Codex at ${goneRoot}`);
    expect(JSON.parse(readFileSync(registryPath, "utf8")).targets).toHaveLength(2);

    const result = setupOperation(["--registered", "--yes"], ctx);
    expect(result.exitCode).toBe(0);
    expect(existsSync(goneRoot)).toBe(false);
    const { targets } = JSON.parse(readFileSync(registryPath, "utf8"));
    expect(targets.map(({ root }: { root: string }) => root)).toEqual([keptRoot]);
  } finally {
    cleanup();
  }
});

test("reconciliation removes a renamed skill EQNX installed earlier", () => {
  const { dir, cleanup } = tempDir("trace-reconcile-renamed-");
  try {
    const skillsRoot = join(dir, ".codex", "skills");
    const registryPath = join(dir, ".trace", "integrations.json");
    const ctx = {
      env: { HOME: dir, TRACE_CLI_PATH: CLI_PATH },
      cwd: dir,
      stdin: "",
    };
    expect(setupOperation(["--tool", "codex", "--yes"], ctx).exitCode).toBe(0);

    // Rewind to how a release before the rename left this machine.
    rmSync(join(skillsRoot, "eqnx"), { recursive: true });
    mkdirSync(join(skillsRoot, "trace"));
    writeFileSync(join(skillsRoot, "trace", "SKILL.md"), "name: trace\n");
    mkdirSync(join(skillsRoot, "mine"));
    writeFileSync(join(skillsRoot, "mine", "SKILL.md"), "name: mine\n");
    const registry = JSON.parse(readFileSync(registryPath, "utf8"));
    registry.targets[0].skills = registry.targets[0].skills.map(
      (skill: string) => (skill === "eqnx" ? "trace" : skill),
    );
    writeFileSync(registryPath, JSON.stringify(registry));

    const preview = setupOperation(["--registered"], ctx);
    expect(preview.stdout).toContain("removes old skills: trace");
    expect(existsSync(join(skillsRoot, "trace"))).toBe(true);

    const result = setupOperation(["--registered", "--yes"], ctx);

    expect(result.exitCode).toBe(0);
    expect(existsSync(join(skillsRoot, "eqnx", "SKILL.md"))).toBe(true);
    expect(existsSync(join(skillsRoot, "trace"))).toBe(false);
    expect(existsSync(join(skillsRoot, "mine", "SKILL.md"))).toBe(true);
    const { targets } = JSON.parse(readFileSync(registryPath, "utf8"));
    expect(targets[0].skills).toContain("eqnx");
    expect(targets[0].skills).not.toContain("trace");
  } finally {
    cleanup();
  }
});

test("setup leaves a trace skill it did not install alone", () => {
  const { dir, cleanup } = tempDir("trace-reconcile-unowned-");
  try {
    const own = join(dir, ".codex", "skills", "trace", "SKILL.md");
    mkdirSync(join(dir, ".codex", "skills", "trace"), { recursive: true });
    writeFileSync(own, "mine\n");

    const result = setupOperation(["--tool", "codex", "--yes"], {
      env: { HOME: dir, TRACE_CLI_PATH: CLI_PATH },
      cwd: dir,
      stdin: "",
    });

    expect(result.exitCode).toBe(0);
    expect(readFileSync(own, "utf8")).toBe("mine\n");
  } finally {
    cleanup();
  }
});
