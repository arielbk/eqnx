import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { writeAuthToken } from "../auth-service.ts";
import { boardOperation } from "./board-operations.ts";

const CLOUD = "https://app.eqnx.ai";
const LOCAL = "http://127.0.0.1:51234/";

let home: string;
let env: Record<string, string | undefined>;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "eqnx-board-command-"));
  env = { HOME: home, TRACE_DB: join(home, "trace.sqlite") };
});

afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

function board(args: string[], start = vi.fn(async () => running())) {
  const open = vi.fn();
  return { open, start, result: boardOperation(args, { env }, { open, start }) };
}

const running = () => ({
  url: LOCAL,
  port: 51234,
  close: () => Promise.resolve(),
});

test("signed in, it opens the cloud board and starts nothing", async () => {
  writeAuthToken(env, { accessToken: "token" });
  const { open, start, result } = board([]);

  expect(await result).toMatchObject({
    exitCode: 0,
    stdout: expect.stringContaining(CLOUD),
  });
  expect(open.mock.calls).toEqual([[CLOUD]]);
  expect(start).not.toHaveBeenCalled();
});

test("signed out, it runs the local board and says how to stop it", async () => {
  const { open, start, result } = board([]);

  const { exitCode, stdout } = await result;
  expect(exitCode).toBe(0);
  expect(stdout).toContain(LOCAL);
  expect(stdout).toContain("Ctrl-C");
  expect(open.mock.calls).toEqual([[LOCAL]]);
  expect(start).toHaveBeenCalledOnce();
});

test("--local runs the local board even when signed in", async () => {
  writeAuthToken(env, { accessToken: "token" });
  const { open, result } = board(["--local"]);

  expect((await result).exitCode).toBe(0);
  expect(open.mock.calls).toEqual([[LOCAL]]);
});

test("a local board that cannot start says why", async () => {
  const { open, result } = board(
    ["--local"],
    vi.fn(() => Promise.reject(new Error("listen EPERM"))),
  );

  expect(await result).toMatchObject({
    exitCode: 2,
    stderr: expect.stringContaining("listen EPERM"),
  });
  expect(open).not.toHaveBeenCalled();
});

test("an option it does not know is refused", async () => {
  const { start, result } = board(["--hosted"]);

  expect((await result).stderr).toContain("Usage: eqnx board [--local]");
  expect(start).not.toHaveBeenCalled();
});
