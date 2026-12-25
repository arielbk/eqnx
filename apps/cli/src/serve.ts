import { existsSync, readFileSync, statSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  handleLocalAuthRequest,
  handleTraceApiRequest,
  resolveAutoSyncEnabled,
  resolveDatabasePath,
  writeTraceApiResponse,
  type LocalAuthService,
} from "@trace/core";
import { readAuthToken } from "./auth-service.ts";
import type { AutomaticSyncReason } from "./commands/automatic-sync-policy.ts";
import { requestAutomaticSync } from "./commands/sync.ts";
import { resolvePackagedVersion } from "./commands/setup-operations.ts";
import { createLocalAuthService } from "./local-auth.ts";

export type TraceServer = {
  url: string;
  port: number;
  close: () => Promise<void>;
};

export type StartTraceServeOptions = {
  port?: number;
  host?: string;
  /** Injectable server, used by tests (the unit env cannot bind sockets). */
  server?: Server;
  /** Injectable background-sync trigger; defaults to the real fire-and-forget
   * spawn. Overridden by tests. */
  triggerSync?: (env: Record<string, string | undefined>, options?: { reason?: AutomaticSyncReason }) => void;
};

/** Debounce between a board mutation and the follow-up background sync, so a
 * burst of pins/archives coalesces into one sync shortly after it ends. */
export const MUTATION_SYNC_DELAY_MS = 5_000;

/** Minimum gap between focus-requested syncs (`POST /api/sync`). */
export const REQUEST_SYNC_MIN_INTERVAL_MS = 15_000;

/** How often the long-running serve process syncs in the background, keeping
 * an idle-but-open board's database converging with other machines. */
export const PERIODIC_SYNC_INTERVAL_MS = 5 * 60_000;

export type ServeSyncHooks = {
  onMutation: () => void;
  requestSync: () => void;
  onLoginComplete: () => void;
};

/**
 * Sync scheduling for the serve process: board mutations debounce into one
 * background sync shortly after the burst ends; explicit requests (the board
 * client on window focus) run immediately but at most once per
 * {@link REQUEST_SYNC_MIN_INTERVAL_MS}. The trigger itself no-ops when logged
 * out, so no path needs an auth check here.
 *
 * A completed login is the one case that neither schedules nor throttles: it
 * happens once, it is the moment the process stops being logged out, and the
 * user is watching. Making it share the request throttle would let the board's
 * own start-up sync swallow it.
 */
export function createSyncHooks(
  trigger: () => void,
  now: () => number = Date.now,
  onLoginComplete: () => void = trigger,
  onChange: () => void = trigger,
): ServeSyncHooks {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastRequestedAt = -Infinity;
  return {
    onMutation: () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        onChange();
      }, MUTATION_SYNC_DELAY_MS);
      timer.unref?.();
    },
    requestSync: () => {
      if (now() - lastRequestedAt < REQUEST_SYNC_MIN_INTERVAL_MS) return;
      lastRequestedAt = now();
      trigger();
    },
    onLoginComplete,
  };
}

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".map": "application/json",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain",
};

declare global {
  // Set by the generated CLI bundle before temporary module extraction.
  // Source builds leave it undefined and fall back to apps/web/dist.
  var __TRACE_BUNDLE_DIR__: string | undefined;
}

/** Resolve a request path to a file inside `assetsDir`, or null if it escapes
 * the directory or doesn't exist as a file. */
function resolveAssetFile(assetsDir: string, urlPath: string): string | null {
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(urlPath);
  } catch {
    return null;
  }

  const root = resolve(assetsDir);
  const candidate = normalize(join(root, decodedPath));
  if (candidate !== root && !candidate.startsWith(root + sep)) {
    return null;
  }

  try {
    return statSync(candidate).isFile() ? candidate : null;
  } catch {
    return null;
  }
}

function serveFile(res: ServerResponse, filePath: string): void {
  res.statusCode = 200;
  res.setHeader(
    "content-type",
    CONTENT_TYPES[extname(filePath)] ?? "application/octet-stream",
  );
  res.end(readFileSync(filePath));
}

/**
 * The `eqnx serve` request handler. API routing goes through the shared
 * `@trace/core` router, so the served endpoints match the Vite dev middleware
 * exactly. Non-API requests are served from `assetsDir` (the built web SPA);
 * without an assets directory they get a 404.
 */
export function createServeRequestListener(
  databasePath: string,
  assetsDir?: string,
  syncHooks?: ServeSyncHooks,
  /** Reads the effective AutoSync mode; called per request because the user may
   * run `eqnx config set auto-sync` while the board is open. */
  resolveAutoSync?: () => boolean,
  /** Runs board-initiated login/logout. Absent means this host serves no
   * `/api/local-auth` routes. */
  localAuth?: LocalAuthService,
  /** The EQNX version this process is running, reported by the handshake. */
  runtimeVersion?: string,
  hasAccountCredentials?: () => boolean,
): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    const url = req.url ?? "/";
    const method = req.method ?? "GET";

    if (!isLoopbackHostHeader(req.headers?.host)) {
      res.statusCode = 421;
      res.end("Loopback Host required");
      return;
    }

    if (isForeignApiRequest(req, url)) {
      res.statusCode = 403;
      res.end("Cross-origin API access denied");
      return;
    }

    const dispatch = (body?: string): void => {
      // Auth routes are asynchronous (they reach the hosted server), so they
      // are routed ahead of the synchronous database API rather than through it.
      const authResponse = localAuth
        ? handleLocalAuthRequest(method, url, body, localAuth)
        : null;
      if (authResponse) {
        void authResponse.then((response) =>
          writeTraceApiResponse(res, response),
        );
        return;
      }

      const response = handleTraceApiRequest(databasePath, method, url, body, {
        // There is always one: the default unless another is configured.
        syncServerConfigured: true,
        accountCredentialsPresent: hasAccountCredentials?.(),
        autoSyncEnabled: resolveAutoSync?.(),
        onMutation: syncHooks?.onMutation,
        requestSync: syncHooks?.requestSync,
        runtimeVersion,
      });

      if (response) {
        writeTraceApiResponse(res, response);
        return;
      }

      serveOrFallback(res, url, assetsDir);
    };

    // Only methods that carry a payload need their body buffered, and only when
    // `req` is a real stream (tests drive a bare {method,url} object).
    if (methodMayHaveBody(method) && typeof req.on === "function") {
      collectRequestBody(req, dispatch);
    } else {
      dispatch();
    }
  };
}

/**
 * Whether another website is calling the API. Browsers send `Origin` with every
 * request that could change something, and this server grants no other origin
 * anything, so any origin but its own is refused. A `null` origin and another
 * port on this machine count as other sites.
 */
function isForeignApiRequest(req: IncomingMessage, rawUrl: string): boolean {
  const path = rawUrl.split("?", 1)[0] ?? rawUrl;
  const origin = req.headers?.origin;
  return (
    path.startsWith("/api/") &&
    origin !== undefined &&
    origin.toLowerCase() !== `http://${req.headers.host}`.toLowerCase()
  );
}

/**
 * Whether the request names this machine. A website can point its own name at
 * 127.0.0.1 and then be same-origin with this server, but its requests still
 * carry that name.
 */
function isLoopbackHostHeader(host: string | undefined): boolean {
  if (!host) return false;
  const match = /^(localhost|127\.0\.0\.1|\[::1\])(?::([0-9]{1,5}))?$/i.exec(
    host,
  );
  if (!match) return false;
  if (!match[2]) return true;
  const port = Number(match[2]);
  return port > 0 && port <= 65_535;
}

function isLoopbackBindHost(host: string): boolean {
  return host === "127.0.0.1" || host === "localhost" || host === "::1";
}

/** HTTP methods whose request body the API may need to read. */
function methodMayHaveBody(method: string): boolean {
  return method === "POST" || method === "PUT" || method === "PATCH";
}

/** Buffer a request body to a UTF-8 string, then hand it to `onBody`. */
function collectRequestBody(
  req: IncomingMessage,
  onBody: (body: string) => void,
): void {
  const chunks: Buffer[] = [];
  req.on("data", (chunk: Buffer) => chunks.push(chunk));
  req.on("end", () => onBody(Buffer.concat(chunks).toString("utf8")));
  req.on("error", () => onBody(""));
}

/** Serve a static asset for `url`, falling back to index.html, else 404. */
function serveOrFallback(
  res: ServerResponse,
  url: string,
  assetsDir?: string,
): void {
  const urlPath = url.split("?", 1)[0] ?? url;
  const assetFile = assetsDir
    ? (resolveAssetFile(assetsDir, urlPath) ??
      // SPA fallback: client-side routes resolve to index.html.
      resolveAssetFile(assetsDir, "/index.html"))
    : null;
  if (assetFile) {
    serveFile(res, assetFile);
    return;
  }

  res.statusCode = 404;
  res.end();
}

/**
 * Locate the built web SPA relative to this module: `apps/web/dist` when
 * running from the repo (`src/` or `dist/`). Returns undefined when no build
 * exists — `eqnx serve` then runs API-only.
 */
export function resolveWebAssetsDir(
  moduleDir: string = dirname(fileURLToPath(import.meta.url)),
  bundleDir: string | undefined = globalThis.__TRACE_BUNDLE_DIR__,
): string | undefined {
  if (bundleDir) {
    const bundledAssets = resolve(bundleDir, "web");
    if (existsSync(join(bundledAssets, "index.html"))) return bundledAssets;
  }

  const distAssets = resolve(moduleDir, "web");
  if (existsSync(join(distAssets, "index.html"))) return distAssets;

  const candidate = resolve(moduleDir, "../../web/dist");
  return existsSync(join(candidate, "index.html")) ? candidate : undefined;
}

/** Build the `eqnx serve` HTTP server bound to the resolved trace database. */
export function createTraceServeServer(
  env: Record<string, string | undefined>,
  assetsDir: string | undefined = resolveWebAssetsDir(),
  syncHooks?: ServeSyncHooks,
): Server {
  return createServer(
    createServeRequestListener(
      resolveDatabasePath(env),
      assetsDir,
      syncHooks,
      () => resolveAutoSyncEnabled(env),
      // Signing in is a mutation of what this machine can see, so it belongs on
      // the same sync trigger the board's mutations already use.
      createLocalAuthService(env, {
        onLoginComplete: syncHooks?.onLoginComplete,
      }),
      env.TRACE_CURRENT_VERSION ?? resolvePackagedVersion(),
      () => Boolean(readAuthToken(env)),
    ),
  );
}

/** Start the server on any free loopback port, and resolve once it listens. */
export function startTraceServe(
  env: Record<string, string | undefined>,
  options: StartTraceServeOptions = {},
): Promise<TraceServer> {
  const host = options.host ?? "127.0.0.1";
  if (!isLoopbackBindHost(host)) {
    return Promise.reject(
      new Error("the board must bind to a loopback host"),
    );
  }
  const triggerSync = options.triggerSync ?? requestAutomaticSync;
  const server =
    options.server ??
    createTraceServeServer(
      env,
      undefined,
      createSyncHooks(
        () => triggerSync(env, { reason: "board" }),
        Date.now,
        () => triggerSync(env, { reason: "login" }),
        () => triggerSync(env, { reason: "command" }),
      ),
    );

  // Fire-and-forget a sync as the board starts, so a freshly opened board
  // reflects other machines. No-ops instantly when logged out or offline.
  triggerSync(env, { reason: "board" });

  // Between mutations, keep an idle-but-open board converging with other
  // machines. unref'd so the timer never holds the process alive on its own.
  const periodicSync = setInterval(
    () => triggerSync(env, { reason: "board" }),
    PERIODIC_SYNC_INTERVAL_MS,
  );
  periodicSync.unref?.();

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, host, () => {
      server.removeListener("error", reject);
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `http://${host === "::1" ? `[${host}]` : host}:${port}/`,
        port,
        close: () =>
          new Promise<void>((resolveClose, rejectClose) => {
            clearInterval(periodicSync);
            server.close((error) =>
              error ? rejectClose(error) : resolveClose(),
            );
          }),
      });
    });
  });
}
