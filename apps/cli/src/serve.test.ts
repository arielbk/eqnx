import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventEmitter } from "node:events";
import type { Server } from "node:http";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  openTraceStore,
  unzipExportBundle,
  updateConfigFile,
  writeSyncStatusFile,
} from "@trace/core";
import {
  createServeRequestListener,
  createSyncHooks,
  createTraceServeServer,
  MUTATION_SYNC_DELAY_MS,
  PERIODIC_SYNC_INTERVAL_MS,
  REQUEST_SYNC_MIN_INTERVAL_MS,
  resolveWebAssetsDir,
  startTraceServe,
  type ServeSyncHooks,
} from "./serve.ts";
import { openBrowser } from "./open-browser.ts";

let dir: string;
let databasePath: string;
let taskId: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "trace-serve-"));
  databasePath = join(dir, "trace.sqlite");
  const store = openTraceStore(databasePath);
  try {
    taskId = store.createTask("checkout").id;
  } finally {
    store.close();
  }
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

type CapturedResponse = {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  rawBody: Buffer | string | undefined;
};

// `eqnx serve` listens on a real socket, which the unit environment forbids
// (EPERM on bind). We drive the request listener directly with a fake req/res
// so the routing + 404 fallback behaviour is exercised without binding.
function makeAssetsDir(): string {
  const assetsDir = join(dir, "web");
  mkdirSync(join(assetsDir, "assets"), { recursive: true });
  writeFileSync(
    join(assetsDir, "index.html"),
    "<!doctype html><title>EQNX</title>",
  );
  writeFileSync(join(assetsDir, "assets", "app.js"), "console.log('trace');");
  return assetsDir;
}

function dispatch(
  method: string,
  url: string,
  assetsDir?: string,
  syncHooks?: ServeSyncHooks,
  requestHeaders: Record<string, string> = {},
  runtimeVersion?: string,
): CapturedResponse {
  const captured: CapturedResponse = {
    statusCode: 200,
    headers: {},
    body: "",
    rawBody: undefined,
  };
  const res = {
    set statusCode(value: number) {
      captured.statusCode = value;
    },
    get statusCode() {
      return captured.statusCode;
    },
    setHeader(name: string, value: string) {
      captured.headers[name.toLowerCase()] = value;
    },
    end(chunk?: Buffer | string) {
      captured.rawBody = chunk;
      captured.body = chunk === undefined ? "" : chunk.toString("utf8");
    },
  } as unknown as ServerResponse;

  const request = new EventEmitter() as unknown as IncomingMessage &
    EventEmitter;
  Object.assign(request, {
    method,
    url,
    headers: { host: "127.0.0.1:4317", ...requestHeaders },
  });

  createServeRequestListener(
    databasePath,
    assetsDir,
    syncHooks,
    undefined,
    undefined,
    runtimeVersion,
  )(request, res);
  if (method === "POST" || method === "PUT" || method === "PATCH") {
    request.emit("end");
  }
  return captured;
}

test("eqnx serve exposes a read-only connection handshake", () => {
  const response = dispatch(
    "GET",
    "/api/connection",
    undefined,
    undefined,
    undefined,
    "9.8.7",
  );

  expect(response.statusCode).toBe(200);
  expect(JSON.parse(response.body)).toEqual({
    service: "trace",
    protocolVersion: 1,
    runtimeVersion: "9.8.7",
    capabilities: [
      "taskDetails",
      "taskMutations",
      "docEdits",
      "taskExports",
      "account",
      "accountSignOut",
      "sync",
    ],
  });
});

test.each([
  "attacker.example",
  "attacker.example:4317",
  "127.0.0.1.attacker.example",
  "192.168.1.20:4317",
  "",
])("a request for host %j is refused, whatever it asks for", (host) => {
  for (const path of ["/api/tasks", "/"]) {
    const response = dispatch("GET", path, makeAssetsDir(), undefined, { host });

    expect(response.statusCode).toBe(421);
    expect(response.body).toBe("Loopback Host required");
  }
});

test.each([
  "https://attacker.example",
  "https://app.eqnx.ai",
  "https://127.0.0.1:4317",
  "http://127.0.0.1:5173",
  "http://localhost:4317",
  "http://127.0.0.1:4317.attacker.example",
  "null",
])("another website (%s) cannot call the API", (origin) => {
  const onMutation = vi.fn();
  const hooks = { onMutation, requestSync: onMutation, onLoginComplete: onMutation };
  const calls = [
    ["GET", "/api/tasks"],
    ["OPTIONS", "/api/tasks"],
    ["POST", `/api/tasks/${taskId}/archive`],
    ["POST", "/api/sync"],
    ["POST", "/api/local-auth/logout"],
  ] as const;
  for (const [method, path] of calls) {
    const response = dispatch(method, path, undefined, hooks, { origin });

    expect([path, response.statusCode]).toEqual([path, 403]);
    expect(response.headers).not.toHaveProperty("access-control-allow-origin");
  }
  expect(onMutation).not.toHaveBeenCalled();
});

test("the board's own page can change things", () => {
  for (const host of ["127.0.0.1:4317", "localhost:4317", "[::1]:4317"]) {
    const response = dispatch(
      "POST",
      `/api/tasks/${taskId}/archive`,
      undefined,
      undefined,
      { origin: `http://${host}`, host },
    );
    expect(response.statusCode).toBe(200);
  }
});

test("eqnx serve responds to GET /api/tasks with live summaries", () => {
  const response = dispatch("GET", "/api/tasks");

  expect(response.statusCode).toBe(200);
  expect(response.headers["content-type"]).toBe("application/json");
  const summaries = JSON.parse(response.body) as Array<{ title: string }>;
  expect(summaries.map((s) => s.title)).toEqual(["checkout"]);
});

test("eqnx serve responds to GET /api/tasks/:id/timeline with the live timeline", () => {
  const response = dispatch("GET", `/api/tasks/${taskId}/timeline`);

  expect(response.statusCode).toBe(200);
  const timeline = JSON.parse(response.body) as { task: { id: string } };
  expect(timeline.task.id).toBe(taskId);
});

test("eqnx serve returns zip bytes from GET /api/tasks/:ref/export", () => {
  const response = dispatch("GET", `/api/tasks/${taskId}/export`);
  const date = new Date().toISOString().slice(0, 10);

  expect(response.statusCode).toBe(200);
  expect(response.headers["content-type"]).toBe("application/zip");
  expect(response.headers["content-disposition"]).toBe(
    `attachment; filename="checkout-${date}.zip"`,
  );
  expect(response.rawBody).toBeInstanceOf(Uint8Array);
  expect(typeof response.rawBody).not.toBe("string");
  const files = unzipExportBundle(response.rawBody as Uint8Array);
  expect(
    Object.keys(files).some((path) => path.endsWith("/manifest.json")),
  ).toBe(true);
});

test("eqnx serve serves a known asset from the web assets directory", () => {
  const response = dispatch("GET", "/assets/app.js", makeAssetsDir());

  expect(response.statusCode).toBe(200);
  expect(response.headers["content-type"]).toBe("text/javascript");
  expect(response.body).toBe("console.log('trace');");
});

test("eqnx serve serves binary assets byte-for-byte", () => {
  const assetsDir = makeAssetsDir();
  // A minimal PNG header: bytes outside valid UTF-8, which a text read mangles
  // into replacement characters.
  const pngBytes = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);
  writeFileSync(join(assetsDir, "assets", "icon.png"), pngBytes);

  const response = dispatch("GET", "/assets/icon.png", assetsDir);

  expect(response.statusCode).toBe(200);
  expect(response.headers["content-type"]).toBe("image/png");
  expect(Buffer.isBuffer(response.rawBody)).toBe(true);
  expect(response.rawBody).toEqual(pngBytes);
});

test("eqnx serve falls back to index.html for unknown non-API paths", () => {
  const response = dispatch("GET", "/tasks/some-task-slug", makeAssetsDir());

  expect(response.statusCode).toBe(200);
  expect(response.headers["content-type"]).toBe("text/html");
  expect(response.body).toContain("<title>EQNX</title>");
});

test("eqnx serve never serves files outside the assets directory", () => {
  const assetsDir = makeAssetsDir();
  writeFileSync(join(dir, "secret.txt"), "do not serve");

  const response = dispatch("GET", "/%2e%2e/secret.txt", assetsDir);

  expect(response.body).not.toContain("do not serve");
});

test("eqnx serve returns 404 for non-API paths when no assets directory is configured", () => {
  const response = dispatch("GET", "/some/spa/route");

  expect(response.statusCode).toBe(404);
});

// Binding a real socket is forbidden in the unit environment (EPERM), so the
// server is a stand-in that records what it was asked to listen on.
function fakeServer(): Server & { listeningOn: { port: number; host: string }[] } {
  const listeningOn: { port: number; host: string }[] = [];
  return Object.assign(new EventEmitter(), {
    listeningOn,
    listen(port: number, host: string, onListening: () => void) {
      listeningOn.push({ port, host });
      process.nextTick(onListening);
    },
    address: () => ({ port: 51234 }),
    close: (onClose?: (error?: Error) => void) => onClose?.(),
  }) as unknown as Server & { listeningOn: { port: number; host: string }[] };
}

test("the local board takes any free port, on this machine only", async () => {
  const server = fakeServer();

  const running = await startTraceServe({}, { server, triggerSync: () => {} });

  expect(server.listeningOn).toEqual([{ port: 0, host: "127.0.0.1" }]);
  expect(running.url).toBe("http://127.0.0.1:51234/");
  await running.close();
});

test("a board that cannot listen fails instead of waiting", async () => {
  const server = fakeServer();
  Object.assign(server, {
    listen: () => process.nextTick(() => server.emit("error", new Error("EPERM"))),
  });

  await expect(
    startTraceServe({}, { server, triggerSync: () => {} }),
  ).rejects.toThrow("EPERM");
});

test("eqnx serve refuses to bind beyond the loopback interface", async () => {
  const server = fakeServer();

  await expect(
    startTraceServe({}, { host: "0.0.0.0", server, triggerSync: () => {} }),
  ).rejects.toThrow("loopback");
});

test("eqnx serve fires a background sync on start", async () => {
  const server = fakeServer();
  const triggerSync = vi.fn();

  const running = await startTraceServe({}, { server, triggerSync });

  expect(triggerSync).toHaveBeenCalledOnce();
  await running.close();
});

test("board mutations and POST /api/sync reach the sync hooks through the serve listener", () => {
  const syncHooks = {
    onMutation: vi.fn(),
    requestSync: vi.fn(),
    onLoginComplete: vi.fn(),
  };

  dispatch("POST", `/api/tasks/${taskId}/pin`, undefined, syncHooks);
  expect(syncHooks.onMutation).toHaveBeenCalledOnce();
  expect(syncHooks.requestSync).not.toHaveBeenCalled();

  dispatch("POST", "/api/sync", undefined, syncHooks);
  expect(syncHooks.requestSync).toHaveBeenCalledOnce();

  // Reads never schedule a sync.
  dispatch("GET", "/api/tasks", undefined, syncHooks);
  expect(syncHooks.onMutation).toHaveBeenCalledOnce();
});

test("createSyncHooks debounces a burst of mutations into one sync", () => {
  vi.useFakeTimers();
  try {
    const trigger = vi.fn();
    const hooks = createSyncHooks(trigger);

    hooks.onMutation();
    hooks.onMutation();
    vi.advanceTimersByTime(MUTATION_SYNC_DELAY_MS - 1);
    hooks.onMutation();
    expect(trigger).not.toHaveBeenCalled();

    vi.advanceTimersByTime(MUTATION_SYNC_DELAY_MS);
    expect(trigger).toHaveBeenCalledOnce();

    // A later mutation schedules a fresh sync.
    hooks.onMutation();
    vi.advanceTimersByTime(MUTATION_SYNC_DELAY_MS);
    expect(trigger).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

test("createSyncHooks runs a requested sync immediately but throttles repeats", () => {
  let now = 1_000_000;
  const trigger = vi.fn();
  const hooks = createSyncHooks(trigger, () => now);

  hooks.requestSync();
  expect(trigger).toHaveBeenCalledOnce();

  now += REQUEST_SYNC_MIN_INTERVAL_MS - 1;
  hooks.requestSync();
  expect(trigger).toHaveBeenCalledOnce();

  now += 1;
  hooks.requestSync();
  expect(trigger).toHaveBeenCalledTimes(2);
});

test("createSyncHooks syncs on a completed login immediately, without throttling it", () => {
  // A clock that never moves: whatever the request throttle is holding, it is
  // still holding it when the login completes.
  const trigger = vi.fn();
  const hooks = createSyncHooks(trigger, () => 1_000_000);

  // The board's own start-up sync has just run and taken the request throttle
  // with it; a login completing seconds later is exactly the case the periodic
  // interval handles badly, so it must not be swallowed.
  hooks.requestSync();
  hooks.onLoginComplete();

  expect(trigger).toHaveBeenCalledTimes(2);
});

test("eqnx serve syncs periodically while running, and stops on close", async () => {
  vi.useFakeTimers();
  try {
    const server = fakeServer();
    const triggerSync = vi.fn();

    const running = await startTraceServe({}, { server, triggerSync });
    expect(triggerSync).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(PERIODIC_SYNC_INTERVAL_MS);
    expect(triggerSync).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(PERIODIC_SYNC_INTERVAL_MS);
    expect(triggerSync).toHaveBeenCalledTimes(3);

    await running.close();
    vi.advanceTimersByTime(PERIODIC_SYNC_INTERVAL_MS * 2);
    expect(triggerSync).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});

test("resolveWebAssetsDir finds the built web app relative to the cli module", () => {
  const moduleDir = join(dir, "apps", "cli", "src");
  const webDist = join(dir, "apps", "web", "dist");
  mkdirSync(moduleDir, { recursive: true });
  mkdirSync(webDist, { recursive: true });
  writeFileSync(join(webDist, "index.html"), "<!doctype html>");

  expect(resolveWebAssetsDir(moduleDir)).toBe(webDist);
});

test("resolveWebAssetsDir finds web assets beside the plugin bundle", () => {
  const moduleDir = join(dir, "extracted", "bundle");
  const bundleDir = join(dir, "plugin", "bin");
  const pluginWeb = join(bundleDir, "web");
  mkdirSync(moduleDir, { recursive: true });
  mkdirSync(pluginWeb, { recursive: true });
  writeFileSync(join(pluginWeb, "index.html"), "<!doctype html>");

  expect(resolveWebAssetsDir(moduleDir, bundleDir)).toBe(pluginWeb);
});

test("resolveWebAssetsDir finds web assets beside the built CLI bundle", () => {
  const moduleDir = join(dir, "package", "dist");
  const bundledWeb = join(moduleDir, "web");
  mkdirSync(bundledWeb, { recursive: true });
  writeFileSync(join(bundledWeb, "index.html"), "<!doctype html>");

  expect(resolveWebAssetsDir(moduleDir)).toBe(bundledWeb);
});

test("resolveWebAssetsDir returns undefined when no built web app exists", () => {
  const moduleDir = join(dir, "apps", "cli", "src");
  const hostedWebDist = join(dir, "apps", "web", "dist-hosted");
  mkdirSync(moduleDir, { recursive: true });
  mkdirSync(hostedWebDist, { recursive: true });
  writeFileSync(join(hostedWebDist, "index.html"), "<!doctype html>");

  expect(resolveWebAssetsDir(moduleDir)).toBeUndefined();
});

test("openBrowser launches the platform opener with the url", () => {
  const launched: Array<{ command: string; args: string[] }> = [];
  const spawn = (command: string, args: string[]) => {
    launched.push({ command, args });
    return { unref: () => {}, on: () => {} };
  };

  openBrowser("http://127.0.0.1:4317/", "darwin", spawn);
  openBrowser("http://127.0.0.1:4317/", "linux", spawn);

  expect(launched).toEqual([
    { command: "open", args: ["http://127.0.0.1:4317/"] },
    { command: "xdg-open", args: ["http://127.0.0.1:4317/"] },
  ]);
});

test("the serve process reports the EQNX version it is actually running", () => {
  const env = {
    HOME: dir,
    TRACE_DB: databasePath,
    TRACE_CURRENT_VERSION: "4.5.6",
  };
  const server = createTraceServeServer(env, undefined);
  const captured: { body: string } = { body: "" };

  server.emit(
    "request",
    {
      method: "GET",
      url: "/api/connection",
      headers: { host: "127.0.0.1:4317" },
    } as IncomingMessage,
    {
      statusCode: 200,
      setHeader: () => {},
      end: (chunk?: string) => (captured.body = chunk ?? ""),
    } as unknown as ServerResponse,
  );

  expect(JSON.parse(captured.body)).toMatchObject({
    service: "trace",
    runtimeVersion: "4.5.6",
  });
});

test("the board's sync status reports the machine's AutoSync mode as it changes", () => {
  const env = { HOME: dir, TRACE_DB: databasePath };
  const server = createTraceServeServer(env, undefined);
  const readAutoSync = (): unknown => {
    const captured: { body: string } = { body: "" };
    server.emit(
      "request",
      {
        method: "GET",
        url: "/api/sync/status",
        headers: { host: "127.0.0.1:4317" },
      } as IncomingMessage,
      {
        statusCode: 200,
        setHeader: () => {},
        end: (chunk?: string) => (captured.body = chunk ?? ""),
      } as unknown as ServerResponse,
    );
    return (JSON.parse(captured.body) as { autoSync: unknown }).autoSync;
  };

  expect(readAutoSync()).toBe(true);

  // Opting out while the board is open must be visible on the next poll, not
  // only after a restart.
  updateConfigFile(databasePath, { autoSync: false });
  expect(readAutoSync()).toBe(false);
});

test("a stale signed-in status cannot sign in a machine without credentials", () => {
  writeSyncStatusFile(databasePath, { loggedIn: true, identity: "Previous account" });
  const server = createTraceServeServer({ HOME: dir, TRACE_DB: databasePath, TRACE_SERVER_URL: "https://sync.test" });
  let body = "";
  server.emit("request", {
    method: "GET", url: "/api/sync/status", headers: { host: "127.0.0.1:4317" },
  } as IncomingMessage, {
    setHeader: () => {}, end: (chunk: string) => { body = chunk; },
  } as unknown as ServerResponse);
  expect(JSON.parse(body)).toEqual({ state: "logged-out", serverConfigured: true, autoSync: true });
});
