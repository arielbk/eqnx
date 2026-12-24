import {
  AccountNotOpenError,
  AuthenticationRequiredError,
  clearStoredCredentials,
  readJson,
  type ErrorResponse,
} from "../auth-service.ts";
import {
  assertStoreAccount,
  ownershipQuestion,
  resolveSyncAccount,
  UNCONFIRMED_ACCOUNT_MESSAGE,
} from "../account-binding.ts";
import {
  beginSyncRun,
  finalizeSyncRun,
  openTraceStore,
  readSyncIdentity,
  readSyncStatusFile,
  updateSyncStatusFile,
  writeSyncIdentity,
  resolveAutoSyncEnabled,
  resolveConfiguredServerUrl,
  resolveDatabasePath,
  synchronize,
  type SyncDocsPage,
  type SyncDocWrite,
  type SyncDocWriteResult,
  type SyncPayload,
  type SyncResult,
  type SyncTransport,
} from "@trace/core";
import { spawn as nodeSpawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { NO_SERVER_CONFIGURED_MESSAGE, readAuthToken } from "./auth.ts";
import {
  isSynced,
  localSyncFingerprint,
  readAutomaticSyncState,
  shouldRequestAutomaticSync,
  updateAutomaticSyncState,
  withinWindow,
  type AutomaticSyncReason,
  type SyncFingerprint,
} from "./automatic-sync-policy.ts";
import { FileSystemDocumentStore } from "./doc-sync.ts";
import type { CommandResult, Env, Store } from "./seam.ts";

type BackgroundChild = {
  on(event: "error", listener: () => void): unknown;
  unref(): void;
};

type BackgroundSpawn = (
  command: string,
  args: string[],
  options: { detached: true; stdio: "ignore"; env: NodeJS.ProcessEnv },
) => BackgroundChild;

/**
 * Marks a `eqnx sync` process as one EQNX started on the user's behalf rather
 * than one the user typed. Set on the spawned child by
 * {@link requestAutomaticSync}, read back by {@link runSyncCommand} as the
 * execution half of the AutoSync policy: a job queued before the user turned
 * AutoSync off must still refuse to touch the network when it finally runs. A
 * separate process means an in-memory flag would not survive the handoff, so
 * the marker travels in the child's environment.
 */
export const AUTOMATIC_SYNC_ENV_VAR = "TRACE_AUTOMATIC_SYNC";

/**
 * The one entry point for *implicit* task-data synchronization: commands that
 * change something, the end of an agent's turn, sign-in, and the board. It
 * starts an isolated sync process without adding latency to the caller, and it
 * is the scheduling half of the AutoSync policy: with `auto-sync` off, nothing
 * is spawned at all. Explicit `eqnx sync` deliberately does not route through
 * this function, so no caller can bypass the policy by reaching for a
 * lower-level sync helper.
 */
export function requestAutomaticSync(
  env: Env,
  dependencies: {
    spawn?: BackgroundSpawn;
    executable?: string;
    /** Why now; see {@link AutomaticSyncReason}. Defaults to `command`. */
    reason?: AutomaticSyncReason;
  } = {},
): void {
  // Best-effort throughout: nothing here may affect the foreground path.
  try {
    if (!resolveAutoSyncEnabled(env)) return;
    if (!resolveConfiguredServerUrl(env) || !readAuthToken(env)) return;
    const executable = dependencies.executable ?? process.argv[1];
    if (!executable) return;

    const databasePath = resolveDatabasePath(env);
    if (
      !shouldRequestAutomaticSync({
        state: readAutomaticSyncState(databasePath),
        fingerprint: localSyncFingerprint(databasePath),
        now: Date.now(),
        reason: dependencies.reason ?? "command",
      })
    ) {
      return;
    }
    updateAutomaticSyncState(databasePath, {
      lastRequestedAt: new Date().toISOString(),
    });

    const child = (dependencies.spawn ?? nodeSpawn)(
      process.execPath,
      [executable, "sync"],
      {
        detached: true,
        stdio: "ignore",
        env: { ...process.env, ...env, [AUTOMATIC_SYNC_ENV_VAR]: "1" },
      },
    );
    child.on("error", () => {});
    child.unref();
  } catch {
    // The next trigger tries again.
  }
}

type SyncDependencies = {
  fetch?: typeof globalThis.fetch;
  /** How long to wait for another sync of this store to finish. */
  lockWaitMs?: number;
};

export async function runSyncCommand(
  env: Env,
  dependencies: SyncDependencies = {},
): Promise<CommandResult> {
  // The execution half of the AutoSync policy. This process was spawned on the
  // user's behalf, possibly seconds before they turned AutoSync off — so the
  // policy is re-read here, at the last moment before any network work. Silent
  // and status-neutral: a refused run is not a sync outcome, so it must not
  // overwrite what the board is showing.
  const automatic = env[AUTOMATIC_SYNC_ENV_VAR] === "1";
  if (automatic && !resolveAutoSyncEnabled(env)) return SILENT;
  const requestedAt = Date.now();

  const serverUrl = resolveConfiguredServerUrl(env);
  if (!serverUrl) {
    // Cloud sync is flagged off without a configured server — soft no-op so a
    // stray `eqnx sync` (foreground or background) never invents a server.
    return { ...SILENT, stdout: `${NO_SERVER_CONFIGURED_MESSAGE}\n` };
  }
  const token = readAuthToken(env)?.accessToken;
  if (!token) {
    return { ...SILENT, stdout: "Not logged in. Run eqnx login.\n" };
  }
  const databasePath = resolveDatabasePath(env);
  const store = openTraceStore(databasePath);
  let runId: string | undefined;
  let locked = false;
  try {
    locked = await takeSyncLock(store, dependencies.lockWaitMs ?? LOCK_WAIT_MS);
    if (!locked) {
      if (automatic) return SILENT;
      return {
        exitCode: 1,
        stdout: "",
        stderr: "Another sync is still running. Try again in a moment.\n",
      };
    }
    // A burst of commands starts a sync each. Whichever ran while this one
    // waited may have sent everything already.
    if (automatic) {
      const state = readAutomaticSyncState(databasePath);
      if (
        Date.parse(state.lastSyncedAt ?? "") > requestedAt &&
        isSynced(state, localSyncFingerprint(databasePath))
      ) {
        return SILENT;
      }
    }

    // Claim the run before the first network call so a board polling mid-sync
    // sees a spinner rather than the previous outcome. The id is what lets a
    // slow run recognise that a newer one has taken over, and refuse to
    // finalize.
    const id = (runId = randomUUID());
    // Restore progress describes a machine that is still acquiring work it does
    // not have: login stamps the opening phase, and a run carries it through to
    // ready. An established machine leaves it alone while it runs, so pushing
    // local edits is never narrated as bringing work onto this machine.
    const restoring =
      readSyncStatusFile(databasePath)?.restore?.phase !== "ready";
    recordSyncStatus(databasePath, (path) =>
      beginSyncRun(path, { id, startedAt: new Date().toISOString() }),
    );
    if (restoring)
      recordSyncStatus(databasePath, (path) =>
        updateSyncStatusFile(path, { restore: { phase: "metadata" } }),
      );

    let fingerprint: SyncFingerprint | undefined;
    const result = await exchange(env, store, {
      serverUrl,
      token,
      fetch: dependencies.fetch ?? globalThis.fetch,
      direction: "both",
      onDocuments: () => {
        if (!restoring) return;
        recordSyncStatus(databasePath, (path) => {
          // A newer run may have taken the file over meanwhile; only the run
          // that owns it gets to narrate its phases.
          if (readSyncStatusFile(path)?.activeRun?.id === id)
            updateSyncStatusFile(path, { restore: { phase: "documents" } });
        });
      },
      // Taken before anything is sent: an edit made while the push is under
      // way then still counts as unsent.
      onPulled: () => {
        fingerprint = localSyncFingerprint(databasePath);
      },
    });
    const syncedAt = new Date().toISOString();
    recordSyncStatus(databasePath, (path) =>
      finalizeSyncRun(path, id, {
        lastSyncedAt: syncedAt,
        lastError: undefined,
        // Always restated on success, restore or not: the count behind the
        // empty-account line has to be this run's, and a run that left docs
        // behind has not finished recovering whatever it skipped.
        restore: {
          phase: result.docs?.deferred ? "partial" : "ready",
          taskCount: store.syncSnapshot().tasks.length,
        },
      }),
    );
    updateAutomaticSyncState(databasePath, {
      lastSyncedAt: syncedAt,
      lastPulledAt: syncedAt,
      fingerprint,
    });
    return report(store, result);
  } catch (error) {
    if (
      error instanceof AuthenticationRequiredError &&
      readAuthToken(env)?.accessToken === token
    ) {
      clearStoredCredentials(env);
    }
    const message = describeFailure(error);
    recordSyncStatus(databasePath, (path) => {
      if (runId) finalizeSyncRun(path, runId, { lastError: message });
    });
    return {
      exitCode: 1,
      stdout: "",
      stderr: `Sync failed: ${message}\n`,
    };
  } finally {
    if (locked) store.releaseSyncLock(process.pid);
    store.close();
  }
}

/** How long a session may wait for the cloud before it starts without it. */
export const PULL_LIMIT_MS = 2_000;

/**
 * Take in what changed elsewhere before an agent reads a task. Sends nothing,
 * says nothing and never throws: offline, slow, signed out or refused, the
 * caller carries on with what this machine has.
 */
export async function pullQuietly(
  env: Env,
  dependencies: {
    fetch?: typeof globalThis.fetch;
    limitMs?: number;
    /** Skip when the cloud was read this recently. */
    unlessWithinMs?: number;
  } = {},
): Promise<void> {
  try {
    if (!resolveAutoSyncEnabled(env)) return;
    const serverUrl = resolveConfiguredServerUrl(env);
    const token = readAuthToken(env)?.accessToken;
    if (!serverUrl || !token) return;
    const databasePath = resolveDatabasePath(env);
    const state = readAutomaticSyncState(databasePath);
    if (
      dependencies.unlessWithinMs !== undefined &&
      withinWindow(state.lastPulledAt, Date.now(), dependencies.unlessWithinMs)
    ) {
      return;
    }

    // One limit for the whole pull, waiting for another sync included.
    const limitMs = dependencies.limitMs ?? PULL_LIMIT_MS;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), limitMs);
    const store = openTraceStore(databasePath);
    let locked = false;
    try {
      locked = await takeSyncLock(store, limitMs);
      if (!locked) return;
      const before = localSyncFingerprint(databasePath);
      await exchange(env, store, {
        serverUrl,
        token,
        fetch: untilAborted(
          dependencies.fetch ?? globalThis.fetch,
          controller.signal,
        ),
        direction: "pull",
        signal: controller.signal,
      });
      updateAutomaticSyncState(databasePath, {
        lastPulledAt: new Date().toISOString(),
        // What was just taken in is not something to send.
        ...(isSynced(state, before)
          ? { fingerprint: localSyncFingerprint(databasePath) }
          : {}),
      });
    } finally {
      clearTimeout(timer);
      if (locked) store.releaseSyncLock(process.pid);
      store.close();
    }
  } catch {
    // Offline or refused. `eqnx sync` says why.
  }
}

/** Give up on a request the moment `signal` fires, even one that ignores its
 * own signal (a name lookup can). */
function untilAborted(
  fetch: typeof globalThis.fetch,
  signal: AbortSignal,
): typeof globalThis.fetch {
  return (input, init) =>
    new Promise((resolve, reject) => {
      const stop = () => reject(new Error("out of time"));
      if (signal.aborted) return stop();
      signal.addEventListener("abort", stop, { once: true });
      fetch(input, init).then(resolve, reject);
    });
}

/** Check whose store this is, then sync it. */
async function exchange(
  env: Env,
  store: Store,
  options: {
    serverUrl: string;
    token: string;
    fetch: typeof globalThis.fetch;
    direction: "both" | "pull";
    signal?: AbortSignal;
    onDocuments?: () => void;
    onPulled?: () => void;
  },
): Promise<SyncResult> {
  const { serverUrl, token, direction, onDocuments, onPulled } = options;
  const databasePath = resolveDatabasePath(env);
  const bound = readSyncIdentity(databasePath);
  if (bound && bound.serverUrl !== serverUrl) {
    throw new Error(
      "This store belongs to a different sync server. Run eqnx login to move it to the configured one, or restore its server-url.",
    );
  }
  const fetch: typeof globalThis.fetch = (input, init) =>
    options.fetch(input, {
      ...init,
      signal: options.signal ?? AbortSignal.timeout(REQUEST_LIMIT_MS),
    });
  // A stored token is always the bound account's, because signing in writes
  // both together. Before sending anything it is checked all the same.
  if (!bound || direction === "both") {
    const account = await resolveSyncAccount(serverUrl, fetch, token);
    assertStoreAccount(env, serverUrl, account);
    if (!bound) {
      if (ownershipQuestion(env, serverUrl, account)) {
        throw new Error(UNCONFIRMED_ACCOUNT_MESSAGE);
      }
      writeSyncIdentity(databasePath, { serverUrl, ...account });
    }
  }
  return synchronize(
    store,
    new HttpSyncTransport(serverUrl, token, fetch),
    new FileSystemDocumentStore(store, databasePath),
    { direction, onDocuments, onPulled },
  );
}

const SILENT: CommandResult = { exitCode: 0, stdout: "", stderr: "" };
const REQUEST_LIMIT_MS = 60_000;
const LOCK_WAIT_MS = 60_000;
const LOCK_POLL_MS = 50;
/** Longer than any sync takes, so only a dead holder is ever replaced. */
const LOCK_MAX_AGE_MS = 10 * 60_000;

async function takeSyncLock(store: Store, waitMs: number): Promise<boolean> {
  const deadline = Date.now() + waitMs;
  for (;;) {
    const taken = store.acquireSyncLock(process.pid, {
      isAlive,
      now: Date.now(),
      maxAgeMs: LOCK_MAX_AGE_MS,
    });
    if (taken) return true;
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, LOCK_POLL_MS));
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // Running, but as somebody else.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function describeFailure(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  if (error.name === "TimeoutError") return "the sync server took too long";
  if (error instanceof TypeError && error.message === "fetch failed") {
    return "could not reach the sync server";
  }
  return error.message;
}

/** What `eqnx sync` prints: counts, then every doc that needs somebody. */
function report(store: Store, result: SyncResult): CommandResult {
  const docs = result.docs;
  const name = ({ taskId, path }: { taskId: string; path: string }) =>
    `${store.getTask(taskId)?.slug ?? taskId}/${path}`;
  const lines = [
    `Sync complete: ${result.pushed} pushed, ${result.pulled} pulled.` +
      (docs && docs.pushed + docs.pulled > 0
        ? ` Docs: ${docs.pushed} pushed, ${docs.pulled} pulled.`
        : "") +
      // The one outcome a "complete" line would misreport: the sync did
      // succeed, and the machine still does not have those docs.
      (docs && docs.deferred > 0
        ? ` ${docs.deferred} doc${docs.deferred === 1 ? " is" : "s are"} not on this machine yet; the next sync retries.`
        : ""),
  ];
  if (docs && docs.conflicts.length > 0) {
    lines.push(
      "Changed both here and in the cloud. Your copy is untouched and not syncing. Combine the two, then delete the conflict file:",
      ...docs.conflicts.map(
        (conflict) =>
          `  ${name(conflict)}${conflict.removedInCloud ? " (removed in the cloud)" : ""}\n    conflict file: ${conflict.conflictPath}`,
      ),
    );
  }
  const problems = docs?.problems ?? [];
  return {
    exitCode: problems.length > 0 ? 1 : 0,
    stdout: `${lines.join("\n")}\n`,
    stderr:
      problems.length > 0
        ? `Not synced:\n${problems.map((problem) => `  ${name(problem)}: ${problem.message}\n`).join("")}`
        : "",
  };
}

/**
 * Persist part of a sync's lifecycle for the board's status header.
 * Best-effort: a write failure here must never change the command's own exit
 * code or output.
 */
function recordSyncStatus(
  databasePath: string,
  write: (databasePath: string) => void,
): void {
  try {
    write(databasePath);
  } catch {
    // The header just won't reflect this sync; the sync itself still stands.
  }
}

/**
 * Attach a watermark to a pull path. Omitting it entirely — rather than
 * sending an empty one — is what asks the server for full state, so a machine
 * that has never pulled and a server that has never heard of cursors both land
 * on the same request the client has always sent.
 */
function withSince(path: string, since?: string): string {
  return since === undefined
    ? path
    : `${path}?since=${encodeURIComponent(since)}`;
}

/** What this computer is called, to say where a doc was last changed. */
function deviceName(): string | undefined {
  const name = hostname()
    .replace(/\.local$/i, "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, "")
    .trim();
  return [...name].slice(0, 64).join("") || undefined;
}

const UNEXPECTED_ANSWER = "the sync server sent something unexpected";

class HttpSyncTransport implements SyncTransport {
  private readonly serverUrl: string;
  private readonly token: string;
  private readonly fetch: typeof globalThis.fetch;

  constructor(
    serverUrl: string,
    token: string,
    fetch: typeof globalThis.fetch,
  ) {
    this.serverUrl = serverUrl;
    this.token = token;
    this.fetch = fetch;
  }

  async push(payload: SyncPayload): Promise<{ accepted: number }> {
    return this.request<{ accepted: number }>("/api/sync/push", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
  }

  async pull(since?: string): Promise<SyncPayload> {
    return this.request<SyncPayload>(withSince("/api/sync/pull", since));
  }

  async pushDocs(writes: SyncDocWrite[]): Promise<SyncDocWriteResult[]> {
    const { results } = await this.request<{ results: SyncDocWriteResult[] }>(
      "/api/sync/docs",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ writes, deviceName: deviceName() }),
      },
    );
    if (!Array.isArray(results)) throw new Error(UNEXPECTED_ANSWER);
    return results;
  }

  async pullDocs(since?: string): Promise<SyncDocsPage> {
    const page = await this.request<SyncDocsPage>(
      withSince("/api/sync/docs", since),
    );
    if (!Array.isArray(page.docs) || typeof page.cursor !== "string") {
      throw new Error(UNEXPECTED_ANSWER);
    }
    return page;
  }

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await this.fetch(`${this.serverUrl}${path}`, {
      ...init,
      headers: {
        ...init.headers,
        authorization: `Bearer ${this.token}`,
      },
    });
    if (response.ok) return (await response.json()) as T;
    const { error, code } = await readJson<ErrorResponse>(response);
    if (response.status === 401) throw new AuthenticationRequiredError();
    if (code === "not_open") throw new AccountNotOpenError();
    throw new Error(
      `server returned ${response.status}${error ? `: ${error}` : ""}`,
    );
  }
}
