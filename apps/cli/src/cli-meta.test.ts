import { expect, test } from "vitest";
import { runTraceCli, runTraceCliAsync } from "./trace.ts";

test.each(["--version", "-v", "version"])(
  "%s prints the running EQNX version",
  async (argument) => {
    const result = await runTraceCliAsync(
      [argument],
      { TRACE_CURRENT_VERSION: "1.2.3" },
      process.cwd(),
    );

    expect(result).toEqual({
      exitCode: 0,
      stdout: "eqnx 1.2.3\n",
      stderr: "",
    });
  },
);

test("non-terminal help remains compact and exhaustive", () => {
  const result = runTraceCli(
    ["--help"],
    { TRACE_CURRENT_VERSION: "1.2.3" },
    process.cwd(),
  );

  expect(result.exitCode).toBe(0);
  expect(result.stderr).toBe("");
  expect(result.stdout).toContain("Usage: eqnx init | eqnx setup");
  expect(result.stdout).toContain("eqnx session");
  expect(result.stdout).toContain("eqnx skill");
});

test("terminal help leads with human workflows instead of the exhaustive command list", async () => {
  const result = await runTraceCliAsync(
    ["--help"],
    { TRACE_CURRENT_VERSION: "1.2.3" },
    process.cwd(),
    "",
    { humanReadable: true },
  );

  expect(result.exitCode).toBe(0);
  expect(result.stderr).toBe("");
  expect(result.stdout).toContain("EQNX v1.2.3");
  expect(result.stdout).toContain("Get started");
  expect(result.stdout).toContain("eqnx setup");
  expect(result.stdout).toContain("eqnx board --local");
  expect(result.stdout).toContain("eqnx task list");
  expect(result.stdout).toContain("eqnx <command> --help");
  expect(result.stdout).not.toContain("eqnx init | eqnx setup");
  expect(result.stdout).toContain("\u001B[");
});

test.each([
  ["NO_COLOR", { NO_COLOR: "1" }],
  ["a dumb terminal", { TERM: "dumb" }],
])("%s disables terminal help colors", async (_label, terminalEnv) => {
  const result = await runTraceCliAsync(
    ["--help"],
    { TRACE_CURRENT_VERSION: "1.2.3", ...terminalEnv },
    process.cwd(),
    "",
    { humanReadable: true },
  );

  expect(result.exitCode).toBe(0);
  expect(result.stdout).not.toContain("\u001B[");
  expect(result.stdout).toContain("EQNX v1.2.3");
});

test("bare terminal invocation shows human help successfully", async () => {
  const result = await runTraceCliAsync(
    [],
    { TRACE_CURRENT_VERSION: "1.2.3" },
    process.cwd(),
    "",
    { humanReadable: true },
  );

  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain("Get started");
  expect(result.stderr).toBe("");
});

test.each([["pair"], ["connection"], ["connection", "status"]])(
  "the retired command eqnx %s is unknown and unlisted",
  async (...argv) => {
    const result = await runTraceCliAsync(argv, { HOME: "/nonexistent" });

    expect(result.exitCode).toBe(2);
    expect(result.stderr).not.toMatch(/eqnx (pair|connection)/);
  },
);

test("a login service left by an earlier version is told it is retired", async () => {
  const result = await runTraceCliAsync(["connection", "run"], {
    HOME: "/nonexistent",
  });

  expect(result).toMatchObject({
    exitCode: 0,
    stdout: "EQNX no longer runs a background service.\n",
  });
});

test("eqnx board is routed and offered as the way to open the board", async () => {
  const result = await runTraceCliAsync(
    ["board", "--hosted"],
    { TRACE_CURRENT_VERSION: "1.2.3" },
    process.cwd(),
  );

  expect(result.exitCode).toBe(2);
  expect(result.stderr).toContain("Usage: eqnx board [--local]");
  expect(
    runTraceCli(["--help"], { TRACE_CURRENT_VERSION: "1.2.3" }, process.cwd())
      .stdout,
  ).toContain("eqnx board");

  const humanReadableHelp = await runTraceCliAsync(
    ["--help"],
    { TRACE_CURRENT_VERSION: "1.2.3" },
    process.cwd(),
    "",
    { humanReadable: true },
  );
  expect(humanReadableHelp.stdout).toContain("eqnx board");
});
