import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createHash, type Hash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import {
  openTraceStore,
  resolveTaskDocsDir,
  SYNC_TEMPORARY_PREFIX,
} from "@trace/core";

/**
 * The scheduling policy for *implicit* syncs — the second half of the decision
 * `requestAutomaticSync` makes, after AutoSync itself is known to be on.
 *
 * It answers "would that sync learn anything?" from local state alone, without
 * touching the network.
 */

/**
 * Why an automatic sync was asked for:
 * - `command`: an `eqnx` command changed something, so it goes up right away.
 * - `turn-end`: an agent finished a turn; only a changed task or doc counts,
 *   because the session itself moves on every turn.
 * - `board`: the board opened, was focused, or its timer fired. These repeat
 *   while nothing happens, so they share a floor.
 * - `login`: the first sync of a sign-in, which nothing may delay.
 */
export type AutomaticSyncReason = "command" | "turn-end" | "board" | "login";

/** The gap between syncs the board asks for, even with unpushed changes. */
export const AUTOMATIC_SYNC_FLOOR_MS = 60_000;

/**
 * How long a machine with nothing to push may stay off the network before it
 * syncs anyway. Skipping a sync skips the *pull* too, so a clean machine that
 * only ever suppressed would never learn about another machine's pushes. This
 * bounds that: remote changes arrive within this window at worst.
 */
export const AUTOMATIC_SYNC_QUIET_MS = 10 * 60_000;

/**
 * Persisted beside the EQNX database as `auto-sync.json`. It has to be on disk
 * rather than in memory because the triggers live in separate, short-lived
 * processes — each `trace` invocation is a fresh process, so an in-memory
 * timestamp would never see the previous request.
 */
export type AutomaticSyncState = {
  /** When an automatic sync was last spawned, for the floor. */
  lastRequestedAt?: string;
  /** When a sync last completed successfully. */
  lastSyncedAt?: string;
  /** {@link localSyncFingerprint} as of that sync, before it sent anything. */
  fingerprint?: SyncFingerprint;
  /** When cloud changes were last taken in, by a sync or by a pull alone. */
  lastPulledAt?: string;
};

/** What this machine holds, as comparable strings. */
export type SyncFingerprint = {
  /** Tasks, docs and their titles. */
  work: string;
  /** Sessions, which change on every turn. */
  sessions: string;
};

/** Location of the policy's state file: `auto-sync.json` beside the database. */
export function resolveAutomaticSyncStatePath(databasePath: string): string {
  return join(dirname(resolve(databasePath)), "auto-sync.json");
}

/** Read the state file, or an empty state when it is absent or malformed. */
export function readAutomaticSyncState(databasePath: string): AutomaticSyncState {
  try {
    const parsed: unknown = JSON.parse(
      readFileSync(resolveAutomaticSyncStatePath(databasePath), "utf8"),
    );
    if (typeof parsed === "object" && parsed !== null) {
      return parsed as AutomaticSyncState;
    }
    return {};
  } catch {
    return {};
  }
}

/** Merge a patch into the state file. Best-effort: a write failure just costs a sync. */
export function updateAutomaticSyncState(
  databasePath: string,
  patch: AutomaticSyncState,
): void {
  try {
    const path = resolveAutomaticSyncStatePath(databasePath);
    mkdirSync(dirname(path), { recursive: true });
    const next = { ...readAutomaticSyncState(databasePath), ...patch };
    const temporaryPath = `${path}.${process.pid}.tmp`;
    writeFileSync(temporaryPath, JSON.stringify(next));
    renameSync(temporaryPath, path);
  } catch {
    // Losing the state only means the next automatic sync runs when it could
    // have been skipped — never a correctness problem.
  }
}

/**
 * What the local machine currently holds. Docs are read from the size and time
 * of each file, so an edit made with any editor counts. Conflict files count
 * too: deleting one is how a conflict is resolved, and that has to be sent.
 */
export function localSyncFingerprint(databasePath: string): SyncFingerprint {
  // A database that does not exist yet has nothing to sync — and must not be
  // created as a side effect of asking whether to sync.
  if (!existsSync(resolve(databasePath))) {
    return { work: "absent", sessions: "absent" };
  }
  const store = openTraceStore(databasePath);
  try {
    const { tasks, sessions } = store.syncFingerprint();
    const docs = createHash("sha256");
    for (const { slug } of store.listTasks()) {
      hashFolder(docs, resolveTaskDocsDir(databasePath, slug));
    }
    return { work: `${tasks}|${docs.digest("hex").slice(0, 16)}`, sessions };
  } finally {
    store.close();
  }
}

function hashFolder(hash: Hash, folder: string): void {
  let entries;
  try {
    entries = readdirSync(folder, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) hashFolder(hash, path);
    else if (entry.isFile() && !entry.name.startsWith(SYNC_TEMPORARY_PREFIX)) {
      const stat = statSync(path, { throwIfNoEntry: false });
      hash.update(`${path}\0${stat?.size}\0${stat?.mtimeMs}\n`);
    }
  }
}

/** Whether nothing has changed here since the state recorded in `state`. */
export function isSynced(
  state: AutomaticSyncState,
  fingerprint: SyncFingerprint,
): boolean {
  return (
    state.lastSyncedAt !== undefined &&
    state.fingerprint?.work === fingerprint.work &&
    state.fingerprint.sessions === fingerprint.sessions
  );
}

/**
 * Whether an automatic sync would learn anything, given what the machine looks
 * like now and what it looked like at the last successful sync.
 */
export function shouldRequestAutomaticSync(input: {
  state: AutomaticSyncState;
  fingerprint: SyncFingerprint;
  now: number;
  reason: AutomaticSyncReason;
}): boolean {
  const { state, fingerprint, now, reason } = input;
  if (reason === "login") return true;
  if (reason === "turn-end") {
    return state.fingerprint?.work !== fingerprint.work;
  }
  if (
    reason === "board" &&
    withinWindow(state.lastRequestedAt, now, AUTOMATIC_SYNC_FLOOR_MS)
  ) {
    return false;
  }
  if (!isSynced(state, fingerprint)) return true;
  // Clean. Sync only once the last one is old enough that a remote change could
  // be waiting.
  return !withinWindow(state.lastSyncedAt, now, AUTOMATIC_SYNC_QUIET_MS);
}

/**
 * Whether `timestamp` is in the last `window` milliseconds. A timestamp in the
 * future is not — a clock that jumped backwards must not suppress syncs until
 * it catches up.
 */
export function withinWindow(
  timestamp: string | undefined,
  now: number,
  window: number,
): boolean {
  if (!timestamp) return false;
  const elapsed = now - Date.parse(timestamp);
  return elapsed >= 0 && elapsed < window;
}
