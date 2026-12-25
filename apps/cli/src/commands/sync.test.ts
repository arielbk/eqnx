import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, test, vi } from "vitest";
import { openTraceStore, readSyncStatus, updateConfigFile } from "@trace/core";
import {
  AUTOMATIC_SYNC_ENV_VAR,
  requestAutomaticSync,
  runSyncCommand,
} from "./sync.ts";

/** A HOME whose `.trace` holds a bearer token, i.e. logged in. */
function loggedInHome(prefix = "trace-sync-cli-"): string {
  const home = mkdtempSync(join(tmpdir(), prefix));
  mkdirSync(join(home, ".trace"));
  writeFileSync(
    join(home, ".trace", "auth.json"),
    JSON.stringify({ accessToken: "secret" }),
  );
  return home;
}

/** Turn AutoSync off for the database this HOME resolves to. */
function disableAutoSync(home: string): void {
  updateConfigFile(join(home, ".trace", "trace.db"), { autoSync: false });
}

test("background sync detaches immediately and logged-out triggers spawn nothing", () => {
  const home = mkdtempSync(join(tmpdir(), "trace-sync-trigger-"));
  const child = { on: vi.fn(), unref: vi.fn() };
  const spawn = vi.fn(() => child);

  requestAutomaticSync({ HOME: home, TRACE_SERVER_URL: "https://sync.test" }, { spawn });
  expect(spawn).not.toHaveBeenCalled();

  mkdirSync(join(home, ".trace"));
  writeFileSync(join(home, ".trace", "auth.json"), JSON.stringify({ accessToken: "secret" }));
  requestAutomaticSync({ HOME: home, TRACE_SERVER_URL: "https://sync.test" }, { spawn, executable: "/trace/cli.js" });

  expect(spawn).toHaveBeenCalledWith(
    process.execPath,
    ["/trace/cli.js", "sync"],
    expect.objectContaining({ detached: true, stdio: "ignore" }),
  );
  expect(child.unref).toHaveBeenCalled();
});

test("an automatic sync request marks the spawned process as automatic", () => {
  const home = loggedInHome("trace-sync-marker-");
  const spawn = vi.fn(() => ({ on: vi.fn(), unref: vi.fn() }));

  requestAutomaticSync({ HOME: home, TRACE_SERVER_URL: "https://sync.test" }, { spawn, executable: "/trace/cli.js" });

  expect(spawn).toHaveBeenCalledWith(
    process.execPath,
    ["/trace/cli.js", "sync"],
    expect.objectContaining({
      env: expect.objectContaining({ [AUTOMATIC_SYNC_ENV_VAR]: "1" }),
    }),
  );
});

test("an automatic sync request spawns nothing while auto-sync is disabled", () => {
  const home = loggedInHome("trace-sync-policy-");
  const spawn = vi.fn(() => ({ on: vi.fn(), unref: vi.fn() }));

  requestAutomaticSync({ HOME: home, TRACE_SERVER_URL: "https://sync.test" }, { spawn, executable: "/trace/cli.js" });
  expect(spawn).toHaveBeenCalledOnce();

  disableAutoSync(home);
  spawn.mockClear();
  requestAutomaticSync({ HOME: home, TRACE_SERVER_URL: "https://sync.test" }, { spawn, executable: "/trace/cli.js" });
  expect(spawn).not.toHaveBeenCalled();
});

test("sync exits with a login hint without making a network call", async () => {
  const home = mkdtempSync(join(tmpdir(), "trace-sync-cli-"));
  const fetch = vi.fn<typeof globalThis.fetch>();
  const result = await runSyncCommand(
    { HOME: home, TRACE_SERVER_URL: "https://sync.test" },
    { fetch },
  );
  expect(result).toEqual({
    exitCode: 0,
    stdout: "Not logged in. Run eqnx login.\n",
    stderr: "",
  });
  expect(fetch).not.toHaveBeenCalled();
});

test("sync sends local rows with the bearer token and prints a summary", async () => {
  const home = mkdtempSync(join(tmpdir(), "trace-sync-cli-"));
  const databasePath = join(home, "trace.db");
  mkdirSync(join(home, ".trace"));
  writeFileSync(join(home, ".trace", "auth.json"), JSON.stringify({ accessToken: "secret" }));
  const store = openTraceStore(databasePath);
  store.createTask("Synced task");
  store.close();
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    expect(init?.headers).toMatchObject({ authorization: "Bearer secret" });
    if (String(input).endsWith("/get-session")) return Response.json({ user: { id: "fixture-user" } });
    if (String(input).endsWith("/sync/docs")) return Response.json({ docs: [], cursor: "0", more: false });
    return String(input).endsWith("/sync/push")
      ? Response.json({ accepted: 1 })
      : Response.json({ tasks: [], sessions: [] });
  });

  const result = await runSyncCommand(
    { HOME: home, TRACE_DB: databasePath, TRACE_SERVER_URL: "https://sync.test" },
    { fetch },
  );
  expect(result).toEqual({
    exitCode: 0,
    stdout: "Sync complete: 1 pushed, 0 pulled.\n",
    stderr: "",
  });
  expect(fetch).toHaveBeenCalledTimes(4);

  // The board can read the last-sync outcome from beside the database.
  const status = readSyncStatus(databasePath);
  expect(status.state).toBe("synced");
  if (status.state === "synced") {
    expect(Number.isNaN(Date.parse(status.lastSyncedAt))).toBe(false);
  }
});

test("a second sync asks the server only for what it has not already seen", async () => {
  const home = loggedInHome("trace-sync-cursor-");
  const databasePath = join(home, "trace.db");
  openTraceStore(databasePath).close();
  const pulls: string[] = [];
  const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
    const url = new URL(String(input));
    switch (url.pathname) {
      case "/api/auth/get-session": return Response.json({ user: { id: "fixture-user" } });
      case "/api/sync/docs":
        pulls.push(`docs:${url.searchParams.get("since") ?? ""}`);
        return Response.json({ docs: [], cursor: "9", more: false });
      case "/api/sync/push":
        return Response.json({ accepted: 0 });
      default:
        pulls.push(`rows:${url.searchParams.get("since") ?? ""}`);
        return Response.json({ tasks: [], sessions: [], cursor: "42" });
    }
  });
  const env = {
    HOME: home,
    TRACE_DB: databasePath,
    TRACE_SERVER_URL: "https://sync.test",
  };

  expect(await runSyncCommand(env, { fetch })).toMatchObject({ exitCode: 0 });
  expect(await runSyncCommand(env, { fetch })).toMatchObject({ exitCode: 0 });

  // The watermark survives the process exiting: it lives in the database, not
  // in the transport, so the second `eqnx sync` picks up where the first left
  // off rather than asking for full state again.
  expect(pulls).toEqual(["rows:", "docs:", "rows:42", "docs:9"]);
});

test("a failed sync records the error for the board without throwing", async () => {
  const home = mkdtempSync(join(tmpdir(), "trace-sync-cli-"));
  const databasePath = join(home, "trace.db");
  mkdirSync(join(home, ".trace"));
  writeFileSync(join(home, ".trace", "auth.json"), JSON.stringify({ accessToken: "secret" }));
  openTraceStore(databasePath).close();
  const fetch = vi.fn<typeof globalThis.fetch>(async () =>
    Response.json({}, { status: 500 }),
  );

  const result = await runSyncCommand(
    { HOME: home, TRACE_DB: databasePath, TRACE_SERVER_URL: "https://sync.test" },
    { fetch },
  );

  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain("Sync failed");

  const status = readSyncStatus(databasePath);
  expect(status.state).toBe("failed");
  if (status.state === "failed") {
    expect(status.lastError).toContain("Could not confirm which account");
    expect(status.lastError).not.toMatch(/signing in again/i);
  }
});

test("a sync that cannot reach the server says so, and not to sign in again", async () => {
  const home = loggedInHome("trace-sync-offline-");
  const databasePath = join(home, ".trace", "trace.db");
  openTraceStore(databasePath).close();

  const result = await runSyncCommand(
    { HOME: home, TRACE_DB: databasePath, TRACE_SERVER_URL: "https://sync.test" },
    { fetch: () => Promise.reject(new TypeError("fetch failed")) },
  );

  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain("Could not reach the sync server at https://sync.test");
  expect(result.stderr).not.toMatch(/sign(ing)? in/i);
});

test("an automatic sync job queued before the opt-out never reaches the network", async () => {
  const home = loggedInHome("trace-sync-boundary-");
  const databasePath = join(home, ".trace", "trace.db");
  openTraceStore(databasePath).close();
  const fetch = vi.fn<typeof globalThis.fetch>();

  // The scheduling check passed a moment ago; the user opts out while the
  // spawned process is still starting up.
  disableAutoSync(home);

  const result = await runSyncCommand(
    {
      HOME: home,
      TRACE_SERVER_URL: "https://sync.test",
      [AUTOMATIC_SYNC_ENV_VAR]: "1",
    },
    { fetch },
  );

  expect(result).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  expect(fetch).not.toHaveBeenCalled();
  // A refused automatic run is not a sync outcome, so it must not overwrite
  // whatever the board is currently showing.
  expect(readSyncStatus(databasePath).state).toBe("logged-out");
});

test("explicit sync still synchronizes while auto-sync is disabled", async () => {
  const home = loggedInHome("trace-sync-explicit-");
  const databasePath = join(home, ".trace", "trace.db");
  const store = openTraceStore(databasePath);
  store.createTask("Manually synced task");
  store.close();
  disableAutoSync(home);

  const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
    if (String(input).endsWith("/get-session")) return Response.json({ user: { id: "fixture-user" } });
    if (String(input).endsWith("/sync/docs")) return Response.json({ docs: [], cursor: "0", more: false });
    return String(input).endsWith("/sync/push")
      ? Response.json({ accepted: 1 })
      : Response.json({ tasks: [], sessions: [] });
  });

  const result = await runSyncCommand(
    { HOME: home, TRACE_SERVER_URL: "https://sync.test" },
    { fetch },
  );

  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain("Sync complete: 1 pushed");
  expect(readSyncStatus(databasePath).state).toBe("synced");
});

test("a sync in flight is visible to the board and cleared by its own outcome", async () => {
  const home = loggedInHome("trace-sync-run-");
  const databasePath = join(home, ".trace", "trace.db");
  openTraceStore(databasePath).close();

  const statesDuringSync: string[] = [];
  const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
    statesDuringSync.push(readSyncStatus(databasePath).state);
    if (String(input).endsWith("/get-session")) return Response.json({ user: { id: "fixture-user" } });
    if (String(input).endsWith("/sync/docs")) return Response.json({ docs: [], cursor: "0", more: false });
    return String(input).endsWith("/sync/push")
      ? Response.json({ accepted: 0 })
      : Response.json({ tasks: [], sessions: [] });
  });

  const result = await runSyncCommand(
    { HOME: home, TRACE_SERVER_URL: "https://sync.test" },
    { fetch },
  );

  expect(result.exitCode).toBe(0);
  // The board polls while the network work is happening, so every read taken
  // mid-run must show a sync in progress.
  expect(new Set(statesDuringSync)).toEqual(new Set(["syncing"]));
  expect(readSyncStatus(databasePath).state).toBe("synced");
});

test("a failed sync clears its run so the board never spins forever", async () => {
  const home = loggedInHome("trace-sync-run-failed-");
  const databasePath = join(home, ".trace", "trace.db");
  openTraceStore(databasePath).close();
  const fetch = vi.fn<typeof globalThis.fetch>(async () =>
    Response.json({}, { status: 500 }),
  );

  await runSyncCommand({ HOME: home, TRACE_SERVER_URL: "https://sync.test" }, { fetch });

  expect(readSyncStatus(databasePath)).toMatchObject({ state: "failed" });
});

test("changing the server URL never sends a bound store's token to the new server", async () => {
  const home = loggedInHome();
  const env = { HOME: home, TRACE_SERVER_URL: "https://different.test" };
  const { resolveDatabasePath, writeSyncIdentity } = await import("@trace/core");
  writeSyncIdentity(resolveDatabasePath(env), { serverUrl: "https://sync.test", accountId: "original" });
  const fetch = vi.fn<typeof globalThis.fetch>();
  const result = await runSyncCommand(env, { fetch });
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toMatch(/different.*server|server.*different/i);
  expect(fetch).not.toHaveBeenCalled();
});

test("sync refuses a token for a different account before pushing rows", async () => {
  const home = loggedInHome();
  const env = { HOME: home, TRACE_SERVER_URL: "https://sync.test" };
  const { resolveDatabasePath, writeSyncIdentity } = await import("@trace/core");
  writeSyncIdentity(resolveDatabasePath(env), { serverUrl: env.TRACE_SERVER_URL, accountId: "original" });
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ user: { id: "different" } }));
  const result = await runSyncCommand(env, { fetch });
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain("original");
  expect(fetch.mock.calls.map(([input]) => String(input))).toEqual(["https://sync.test/api/auth/get-session"]);
});

test("a legacy store cannot push its history into an unproven empty account", async () => {
  const home = loggedInHome();
  const env = { HOME: home, TRACE_SERVER_URL: "https://sync.test" };
  const { resolveDatabasePath, readSyncIdentity } = await import("@trace/core");
  const store = openTraceStore(resolveDatabasePath(env));
  store.createTask("Previously synced work");
  store.setSyncCursor("rows", "42");
  store.close();
  const fetch = vi.fn<typeof globalThis.fetch>(async (input) => String(input).endsWith("/get-session")
    ? Response.json({ user: { id: "unknown-account" } })
    : Response.json({}));
  const result = await runSyncCommand(env, { fetch });
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain("Run eqnx login in a terminal to confirm");
  expect(fetch.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
  expect(readSyncIdentity(resolveDatabasePath(env))).toBeNull();
});


test("login recovery bypasses the automatic sync floor but respects AutoSync off", () => {
  const home = loggedInHome("trace-sync-login-");
  const spawn = vi.fn(() => ({ on: vi.fn(), unref: vi.fn() }));
  const deps = { spawn, executable: "/trace/cli.js" };
  requestAutomaticSync({ HOME: home, TRACE_SERVER_URL: "https://sync.test" }, deps);
  expect(spawn).toHaveBeenCalledOnce();
  requestAutomaticSync({ HOME: home, TRACE_SERVER_URL: "https://sync.test" }, { ...deps, reason: "login" });
  expect(spawn).toHaveBeenCalledTimes(2);
  disableAutoSync(home);
  requestAutomaticSync({ HOME: home, TRACE_SERVER_URL: "https://sync.test" }, { ...deps, reason: "login" });
  expect(spawn).toHaveBeenCalledTimes(2);
});


test("a rejected sync session returns the board to sign-in", async () => {
  const home = loggedInHome("trace-sync-rejected-");
  const databasePath = join(home, "trace.db");
  openTraceStore(databasePath).close();
  const result = await runSyncCommand(
    { HOME: home, TRACE_DB: databasePath, TRACE_SERVER_URL: "https://sync.test" },
    { fetch: async () => Response.json(null, { status: 401 }) },
  );
  expect(result.exitCode).toBe(1);
  expect(readSyncStatus(databasePath).state).toBe("logged-out");
});

test("an account that is signed in but not let in says so and stays signed in", async () => {
  const home = loggedInHome("trace-sync-closed-");
  const env = { HOME: home, TRACE_SERVER_URL: "https://sync.test" };
  const { resolveDatabasePath } = await import("@trace/core");
  const databasePath = resolveDatabasePath(env);
  openTraceStore(databasePath).close();
  const result = await runSyncCommand(env, {
    fetch: async (input) =>
      String(input).endsWith("/get-session")
        ? Response.json({ user: { id: "user" } })
        : Response.json({ error: "no", code: "not_open" }, { status: 403 }),
  });
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain("not open");
  expect(readSyncStatus(databasePath).state).toBe("failed");
});

describe("one sync of a store at a time", () => {
  const env = () => ({
    HOME: loggedInHome("trace-sync-lock-"),
    TRACE_SERVER_URL: "https://sync.test",
  });
  const busy = async (env: Record<string, string>, pid: number) => {
    const { resolveDatabasePath } = await import("@trace/core");
    const store = openTraceStore(resolveDatabasePath(env));
    store.acquireSyncLock(pid, {
      isAlive: () => true,
      now: Date.now(),
      maxAgeMs: 60_000,
    });
    store.close();
  };
  const offline = async () => {
    throw new TypeError("fetch failed");
  };

  test("a second one waits, then says why it gave up", async () => {
    const machine = env();
    // The parent process is certainly running, and is not this one.
    await busy(machine, process.ppid);
    const fetch = vi.fn(offline);
    expect(await runSyncCommand(machine, { fetch, lockWaitMs: 60 })).toMatchObject(
      { exitCode: 1, stderr: expect.stringContaining("still running") },
    );
    expect(
      await runSyncCommand(
        { ...machine, [AUTOMATIC_SYNC_ENV_VAR]: "1" },
        { fetch, lockWaitMs: 60 },
      ),
    ).toEqual({ exitCode: 0, stdout: "", stderr: "" });
    expect(fetch).not.toHaveBeenCalled();
  });

  test("one left behind by a process that died is replaced", async () => {
    const machine = env();
    await busy(machine, 2 ** 30);
    const result = await runSyncCommand(machine, { fetch: offline, lockWaitMs: 60 });
    expect(result.stderr).not.toContain("still running");
  });
});
