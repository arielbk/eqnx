import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import {
  beginSyncRun,
  readSyncStatus,
  writeSyncStatusFile,
} from "@trace/core";
import { runTraceCli } from "../trace.ts";
import { readAuthToken, writeAuthToken } from "../auth-service.ts";
import { openBrowser } from "../open-browser.ts";
import { runAuthCommand } from "./auth.ts";

function tmp(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

function loginFetch(): typeof globalThis.fetch {
  return (async (input) => {
    const url = String(input);
    if (url.endsWith("/device/code")) {
      return Response.json({
        device_code: "device-code",
        user_code: "ABCD-EFGH",
        verification_uri: "https://github.com/login/device",
        interval: 0,
      });
    }
    if (url.endsWith("/get-session")) {
      return Response.json({ user: { id: "user" } });
    }
    return Response.json({ access_token: "bearer-token" });
  }) as typeof globalThis.fetch;
}

test("login polls the device flow and persists its bearer token privately", async () => {
  const home = tmp("trace-auth-home-");
  const requests: Array<{ url: string; body?: unknown }> = [];
  const openedUrls: string[] = [];
  let polls = 0;

  try {
    const result = await runAuthCommand(
      "login",
      { HOME: home, TRACE_SERVER_URL: "http://auth.test/" },
      {
        fetch: async (url, init) => {
          requests.push({
            url: String(url),
            body: init?.body ? JSON.parse(String(init.body)) : undefined,
          });
          if (String(url).endsWith("/device/code")) {
            return Response.json({
              device_code: "device-code",
              user_code: "ABCD-EFGH",
              verification_uri: "https://auth.test/device",
              verification_uri_complete:
                "https://auth.test/device?user_code=ABCD-EFGH",
              interval: 0,
            });
          }
          if (String(url).endsWith("/get-session")) {
            return Response.json({
              user: { id: "octocat", name: "The Octocat", email: "octocat@github.com" },
            });
          }
          polls += 1;
          return polls === 1
            ? Response.json(
                { error: "authorization_pending" },
                { status: 400 },
              )
            : String(url).endsWith("/get-session") ? Response.json({ user: { id: "octocat" } })
            : Response.json({ access_token: "bearer-token" });
        },
        openBrowser: (url) => openedUrls.push(url),
        sleep: async () => undefined,
      },
    );

    expect(result).toEqual({
      exitCode: 0,
      stdout:
        "Sign in at https://auth.test/device?user_code=ABCD-EFGH\nIf your browser does not open, open that page yourself.\n\nCheck that the page shows this code:\n\n  ABCD-EFGH\n\nIf the browser says EQNX Cloud isn't open yet, press Ctrl+C. EQNX still works on this computer without an account.\n\nSigned in.\n",
      stderr: "",
    });
    // The page shows the code from its address, to compare with the one printed.
    expect(openedUrls).toEqual([
      "https://auth.test/device?user_code=ABCD-EFGH",
    ]);
    expect(requests).toEqual([
      {
        url: "http://auth.test/api/auth/device/code",
        body: { client_id: "trace-cli" },
      },
      {
        url: "http://auth.test/api/auth/device/token",
        body: {
          client_id: "trace-cli",
          device_code: "device-code",
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        },
      },
      {
        url: "http://auth.test/api/auth/device/token",
        body: {
          client_id: "trace-cli",
          device_code: "device-code",
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        },
      },
      {
        url: "http://auth.test/api/auth/get-session",
        body: undefined,
      },
    ]);
    expect(JSON.parse(readFileSync(join(home, ".trace", "auth.json"), "utf8"))).toEqual({
      accessToken: "bearer-token",
    });
    expect(statSync(join(home, ".trace")).mode & 0o777).toBe(0o700);
    expect(statSync(join(home, ".trace", "auth.json")).mode & 0o777).toBe(0o600);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("login floors the poll interval and gives up when the device code expires", async () => {
  const home = tmp("trace-auth-home-");
  const sleeps: number[] = [];
  let polls = 0;

  try {
    const result = await runAuthCommand(
      "login",
      { HOME: home, TRACE_SERVER_URL: "http://auth.test" },
      {
        fetch: async (url) => {
          if (String(url).endsWith("/device/code")) {
            return Response.json({
              device_code: "device-code",
              user_code: "ABCD-EFGH",
              verification_uri: "https://auth.test/device",
              interval: 0,
              expires_in: 10,
            });
          }
          polls += 1;
          return Response.json(
            { error: "authorization_pending" },
            { status: 400 },
          );
        },
        openBrowser: () => {},
        sleep: async (milliseconds) => {
          sleeps.push(milliseconds);
        },
      },
    );

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Device code expired");
    // interval: 0 is floored to the RFC 8628 minimum of 5s, so a 10s
    // lifetime allows exactly two polls before giving up.
    expect(sleeps).toEqual([5_000, 5_000]);
    expect(polls).toBe(2);
    expect(() => readFileSync(join(home, ".trace", "auth.json"))).toThrow();
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("whoami reads the stored bearer token and logout clears it", async () => {
  const home = tmp("trace-auth-home-");
  const authDir = join(home, ".trace");

  try {
    const loggedIn = await runAuthCommand(
      "login",
      { HOME: home, TRACE_SERVER_URL: "http://auth.test" },
      {
        fetch: async (url) =>
          String(url).endsWith("/device/code")
            ? Response.json({
                device_code: "device-code",
                user_code: "ABCD-EFGH",
                verification_uri: "https://auth.test/device",
                interval: 0,
              })
            : String(url).endsWith("/get-session") ? Response.json({ user: { id: "octocat" } })
            : Response.json({ access_token: "bearer-token" }),
        openBrowser: () => {},
        sleep: async () => undefined,
      },
    );
    expect(loggedIn.exitCode).toBe(0);

    const whoami = await runAuthCommand(
      "whoami",
      { HOME: home, TRACE_SERVER_URL: "http://auth.test" },
      {
        fetch: async (url, init) => {
          expect(url).toBe("http://auth.test/api/auth/get-session");
          expect(init?.headers).toEqual({
            authorization: "Bearer bearer-token",
          });
          return Response.json({
            user: { id: "octocat", name: "The Octocat", email: "octocat@github.com" },
          });
        },
        sleep: async () => undefined,
      },
    );
    expect(whoami).toEqual({
      exitCode: 0,
      stdout: "The Octocat <octocat@github.com>\n",
      stderr: "",
    });

    expect(await runAuthCommand("logout", { HOME: home })).toEqual({
      exitCode: 0,
      stdout: "Signed out.\n",
      stderr: "",
    });
    expect(() => readFileSync(join(authDir, "auth.json"))).toThrow();
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("whoami treats a null session as logged out", async () => {
  const home = tmp("trace-auth-home-");

  try {
    await runAuthCommand(
      "login",
      { HOME: home, TRACE_SERVER_URL: "http://auth.test" },
      {
        fetch: async (url) =>
          String(url).endsWith("/device/code")
            ? Response.json({
                device_code: "device-code",
                user_code: "ABCD-EFGH",
                verification_uri: "https://auth.test/device",
                interval: 0,
              })
            : Response.json({ access_token: "invalidated-token" }),
        openBrowser: () => {},
        sleep: async () => undefined,
      },
    );

    const result = await runAuthCommand(
      "whoami",
      { HOME: home, TRACE_SERVER_URL: "http://auth.test" },
      { fetch: async () => Response.json(null) },
    );

    expect(result).toEqual({
      exitCode: 1,
      stdout: "",
      stderr: "Not logged in. Run eqnx login.\n",
    });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("login records the signed-in identity and logout clears it for the board", async () => {
  const home = tmp("trace-auth-home-");
  const databasePath = join(home, ".trace", "trace.sqlite");

  try {
    await runAuthCommand(
      "login",
      { HOME: home, TRACE_SERVER_URL: "http://auth.test" },
      {
        fetch: async (url) => {
          if (String(url).endsWith("/device/code")) {
            return Response.json({
              device_code: "device-code",
              user_code: "ABCD-EFGH",
              verification_uri: "https://auth.test/device",
              interval: 0,
            });
          }
          if (String(url).endsWith("/get-session")) {
            return Response.json({
              user: { id: "octocat", name: "The Octocat", email: "octocat@github.com" },
            });
          }
          return Response.json({ access_token: "bearer-token" });
        },
        openBrowser: () => {},
        sleep: async () => undefined,
      },
    );

    // Logged in but not yet synced: identity is known, no sync time yet.
    expect(readSyncStatus(databasePath)).toEqual({
      state: "never-synced",
      restore: { phase: "metadata" },
      identity: "The Octocat <octocat@github.com>",
    });

    await runAuthCommand("logout", { HOME: home });
    expect(readSyncStatus(databasePath)).toEqual({ state: "logged-out" });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("a fresh login does not inherit an abandoned sync run", async () => {
  const home = tmp("trace-auth-home-");
  const databasePath = join(home, ".trace", "trace.sqlite");

  try {
    // A sync process was killed mid-run before this login.
    beginSyncRun(databasePath, {
      id: "killed-run",
      startedAt: new Date().toISOString(),
    });
    await runAuthCommand(
      "login",
      { HOME: home, TRACE_SERVER_URL: "http://auth.test" },
      {
        fetch: async (url) => {
          if (String(url).endsWith("/device/code")) {
            return Response.json({
              device_code: "device-code",
              user_code: "ABCD-EFGH",
              verification_uri: "https://auth.test/device",
              interval: 0,
            });
          }
          if (String(url).endsWith("/get-session")) {
            return Response.json({ user: { id: "octocat", name: "The Octocat" } });
          }
          return Response.json({ access_token: "bearer-token" });
        },
        openBrowser: () => {},
        sleep: async () => undefined,
      },
    );

    expect(readSyncStatus(databasePath)).toEqual({
      state: "never-synced",
      restore: { phase: "metadata" },
      identity: "The Octocat",
    });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("login needs no server address on a new machine", async () => {
  const home = tmp("trace-auth-home-");
  const requests: string[] = [];
  const fetch = (async (input, init) => {
    requests.push(String(input));
    return loginFetch()(input, init);
  }) as typeof globalThis.fetch;

  try {
    const result = await runAuthCommand(
      "login",
      { HOME: home },
      { fetch, openBrowser: () => {}, sleep: async () => {} },
    );

    expect(result.exitCode).toBe(0);
    expect(new Set(requests.map((url) => new URL(url).origin))).toEqual(
      new Set(["https://api.eqnx.ai"]),
    );
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test.each([
  ["is missing", (): never => { throw new Error("spawn xdg-open ENOENT"); }],
  ["fails later", () => ({ unref: () => {}, on: (_: string, failed: () => void) => failed() })],
])("login finishes when the browser opener %s", async (_, spawn) => {
  const home = tmp("trace-auth-home-");
  const printed: string[] = [];

  try {
    const result = await runAuthCommand(
      "login",
      { HOME: home, TRACE_SERVER_URL: "http://auth.test" },
      {
        fetch: loginFetch(),
        openBrowser: (url) => openBrowser(url, "linux", spawn),
        onOutput: (output) => printed.push(output),
        sleep: async () => {},
      },
    );

    expect(result).toMatchObject({ exitCode: 0, stdout: "Signed in.\n" });
    // Printed before waiting, with the code alone on its line.
    expect(printed.join("").split("\n").map((line) => line.trim())).toEqual(
      expect.arrayContaining([
        "Sign in at https://github.com/login/device",
        "ABCD-EFGH",
      ]),
    );
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("Ctrl+C while login waits leaves nothing behind", async () => {
  const home = tmp("trace-auth-home-");
  const env = { HOME: home, TRACE_SERVER_URL: "http://auth.test" };
  const listeners = process.listenerCount("SIGINT");
  const printed: string[] = [];
  const exit = vi.fn((): never => {
    throw new Error("stopped");
  });

  try {
    await runAuthCommand("login", env, {
      fetch: loginFetch(),
      openBrowser: () => {},
      onOutput: (output) => printed.push(output),
      sleep: async () => {
        process.emit("SIGINT");
      },
      exit,
    });

    expect(exit.mock.calls).toEqual([[130]]);
    expect(printed.at(-1)).toBe("\nNot signed in.\n");
    expect(readdirSync(home)).toEqual([]);
    expect(process.listenerCount("SIGINT")).toBe(listeners);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("login resolves the server from config.json when the env var is absent", async () => {
  const home = tmp("trace-auth-home-");

  try {
    const set = runTraceCli(
      ["config", "set", "server-url", "http://configured.test"],
      { HOME: home },
    );
    expect(set.exitCode).toBe(0);

    const requests: string[] = [];
    const result = await runAuthCommand(
      "login",
      { HOME: home },
      {
        fetch: async (url) => {
          requests.push(String(url));
          return String(url).endsWith("/device/code")
            ? Response.json({
                device_code: "device-code",
                user_code: "ABCD-EFGH",
                verification_uri: "https://auth.test/device",
                interval: 0,
              })
            : String(url).endsWith("/get-session") ? Response.json({ user: { id: "octocat" } })
            : Response.json({ access_token: "bearer-token" });
        },
        openBrowser: () => {},
        sleep: async () => undefined,
      },
    );

    expect(result.exitCode).toBe(0);
    expect(requests[0]).toBe("http://configured.test/api/auth/device/code");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("terminal login cannot replace the account bound to the local store", async () => {
  const home = tmp("trace-auth-account-conflict-");
  const env = { HOME: home, TRACE_SERVER_URL: "http://auth.test" };
  try {
    const { resolveDatabasePath, writeSyncIdentity } = await import("@trace/core");
    writeSyncIdentity(resolveDatabasePath(env), { serverUrl: env.TRACE_SERVER_URL, accountId: "original" });
    const result = await runAuthCommand("login", env, { fetch: loginFetch(), sleep: async () => {}, openBrowser: () => {}, prompt: async () => "" });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("original");
    expect(readAuthToken(env)).toBeNull();
  } finally { rmSync(home, { recursive: true, force: true }); }
});


test("whoami clears a rejected session from the board as well as the CLI", async () => {
  const home = tmp("trace-auth-rejected-");
  const databasePath = join(home, ".trace", "trace.sqlite");
  const env = { HOME: home, TRACE_DB: databasePath, TRACE_SERVER_URL: "https://auth.test" };
  try {
    writeAuthToken(env, { accessToken: "expired" });
    writeSyncStatusFile(databasePath, { loggedIn: true, identity: "Previous account" });
    const result = await runAuthCommand("whoami", env, { fetch: async () => Response.json(null) });
    expect(result.stderr).toContain("Not logged in");
    expect(readSyncStatus(databasePath)).toEqual({ state: "logged-out" });
    expect(readAuthToken(env)).toBeNull();
  } finally { rmSync(home, { recursive: true, force: true }); }
});


test("terminal login requests initial recovery after credentials are committed", async () => {
  const home = tmp("trace-auth-restore-");
  const env = { HOME: home, TRACE_SERVER_URL: "https://auth.test" };
  const onLoginComplete = vi.fn(() => { expect(readAuthToken(env)).not.toBeNull(); });
  try {
    const result = await runAuthCommand("login", env, {
      fetch: loginFetch(),
      sleep: async () => {}, openBrowser: () => {}, onLoginComplete,
    });
    expect(result.exitCode).toBe(0);
    expect(onLoginComplete).toHaveBeenCalledOnce();
  } finally { rmSync(home, { recursive: true, force: true }); }
});


test.each([401, 403, 503])("whoami distinguishes rejected credentials from an outage (%s)", async (status) => {
  const home = tmp("trace-auth-status-");
  const databasePath = join(home, ".trace", "trace.sqlite");
  const env = { HOME: home, TRACE_DB: databasePath, TRACE_SERVER_URL: "https://auth.test" };
  try {
    writeAuthToken(env, { accessToken: "token" });
    writeSyncStatusFile(databasePath, { loggedIn: true });
    const result = await runAuthCommand("whoami", env, { fetch: async () => Response.json({}, { status }) });
    expect(result.exitCode).toBe(1);
    expect(readAuthToken(env)?.accessToken ?? null).toBe(status === 503 ? "token" : null);
    expect(readSyncStatus(databasePath).state).toBe(status === 503 ? "never-synced" : "logged-out");
    expect(result.stderr).not.toContain("undefined");
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("whoami does not remove credentials replaced while it checks an old session", async () => {
  const home = tmp("trace-auth-race-");
  const env = { HOME: home, TRACE_SERVER_URL: "https://auth.test" };
  try {
    writeAuthToken(env, { accessToken: "old" });
    await runAuthCommand("whoami", env, { fetch: async () => {
      writeAuthToken(env, { accessToken: "new" });
      return Response.json(null);
    } });
    expect(readAuthToken(env)?.accessToken).toBe("new");
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("a store synced before accounts were recorded is only adopted after a yes", async () => {
  const home = tmp("trace-auth-legacy-");
  const env = { HOME: home, TRACE_SERVER_URL: "http://auth.test" };
  try {
    const { openTraceStore, readSyncIdentity, resolveDatabasePath } =
      await import("@trace/core");
    const databasePath = resolveDatabasePath(env);
    const store = openTraceStore(databasePath);
    store.createTask("Synced long ago");
    store.setSyncCursor("rows", "42");
    store.close();
    const login = (answer: string) =>
      runAuthCommand("login", env, {
        fetch: loginFetch(),
        sleep: async () => {},
        openBrowser: () => {},
        prompt: async () => answer,
      });

    expect(await login("")).toMatchObject({ exitCode: 1 });
    expect(readAuthToken(env)).toBeNull();

    expect(await login("yes")).toMatchObject({ exitCode: 0 });
    expect(readSyncIdentity(databasePath)).toMatchObject({ accountId: "user" });
    // The old position means nothing to a sync that keeps revisions.
    const after = openTraceStore(databasePath);
    expect(after.syncCursor("rows")).toBeNull();
    expect(after.listTasks()).toHaveLength(1);
    after.close();
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("a server that moved is the same account, and its revisions start over", async () => {
  const home = tmp("trace-auth-moved-");
  const env = { HOME: home, TRACE_SERVER_URL: "http://auth.test" };
  try {
    const { openTraceStore, readSyncIdentity, resolveDatabasePath, writeSyncIdentity } =
      await import("@trace/core");
    const databasePath = resolveDatabasePath(env);
    writeSyncIdentity(databasePath, { serverUrl: "http://old.test", accountId: "user" });
    const store = openTraceStore(databasePath);
    store.setSyncCursor("documents", "42");
    store.close();
    const result = await runAuthCommand("login", env, {
      fetch: loginFetch(), sleep: async () => {}, openBrowser: () => {},
    });
    expect(result).toMatchObject({ exitCode: 0 });
    expect(readSyncIdentity(databasePath)).toMatchObject({ serverUrl: "http://auth.test" });
    const after = openTraceStore(databasePath);
    expect(after.syncCursor("documents")).toBeNull();
    after.close();
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("a moved server that knows another id asks, even when the name matches", async () => {
  const home = tmp("trace-auth-moved-id-");
  const env = { HOME: home, TRACE_SERVER_URL: "http://auth.test" };
  try {
    const { openTraceStore, readSyncIdentity, resolveDatabasePath, writeSyncIdentity } =
      await import("@trace/core");
    const databasePath = resolveDatabasePath(env);
    const recorded = {
      serverUrl: "http://old.test",
      accountId: "old-id",
      identity: "Octocat <octocat@github.com>",
    };
    writeSyncIdentity(databasePath, recorded);
    const store = openTraceStore(databasePath);
    store.setSyncCursor("documents", "42");
    store.close();
    const questions: string[] = [];
    const login = (answer: string) =>
      runAuthCommand("login", env, {
        fetch: (async (input, init) =>
          String(input).endsWith("/get-session")
            ? Response.json({
                user: { id: "new-id", name: "Octocat", email: "octocat@github.com" },
              })
            : loginFetch()(input, init)) as typeof globalThis.fetch,
        sleep: async () => {},
        openBrowser: () => {},
        prompt: async (question) => {
          questions.push(question);
          return answer;
        },
      });

    expect(await login("no")).toMatchObject({ exitCode: 1 });
    expect(readAuthToken(env)).toBeNull();
    expect(readSyncIdentity(databasePath)).toMatchObject(recorded);
    expect(questions[0]).toContain("http://old.test");

    expect(await login("yes")).toMatchObject({ exitCode: 0 });
    expect(readSyncIdentity(databasePath)).toMatchObject({
      serverUrl: "http://auth.test",
      accountId: "new-id",
    });
    const after = openTraceStore(databasePath);
    expect(after.syncCursor("documents")).toBeNull();
    after.close();
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
