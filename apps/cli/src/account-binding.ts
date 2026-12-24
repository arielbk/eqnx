import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import {
  isSameSyncAccount,
  openTraceStore,
  readSyncIdentity,
  resolveDatabasePath,
  resolveSyncIdentityPath,
  writeSyncIdentity,
} from "@trace/core";
import {
  fetchSession,
  AccountNotOpenError,
  AuthenticationRequiredError,
  identityFromSession,
  resolveAuthTokenPath,
  writeAuthToken,
  type AuthFetch,
} from "./auth-service.ts";
import type { Env } from "./commands/seam.ts";

export interface SyncAccount {
  accountId: string;
  identity?: string;
}
export const ACCOUNT_CONFLICT_GUIDANCE =
  "To use a different account, use a separate HOME and EQNX store for it.";

/** Identity is an authorization prerequisite, not a best-effort display label. */
export async function resolveSyncAccount(
  serverUrl: string,
  fetch: AuthFetch,
  accessToken: string,
): Promise<SyncAccount> {
  let session;
  try {
    session = await fetchSession(serverUrl, fetch, accessToken);
  } catch (error) {
    if (error instanceof AccountNotOpenError) throw error;
    throw new Error(
      "Could not confirm which account signed in. Try signing in again when the sync service is available.",
    );
  }
  if (session === null) throw new AuthenticationRequiredError();
  const accountId = session?.user?.id;
  if (typeof accountId !== "string" || !accountId.trim()) {
    throw new Error(
      "Could not confirm which account signed in. The sync service must return a stable account ID.",
    );
  }
  const identity = identityFromSession(session!);
  return { accountId, ...(identity ? { identity } : {}) };
}

/**
 * Refuse an account other than the one this store's work came from. The same
 * account on another server passes: the service moving to a new address is not
 * a different person, though a new server may have issued a new id.
 */
export function assertStoreAccount(
  env: Env,
  serverUrl: string,
  account: SyncAccount,
): void {
  const bound = readSyncIdentity(resolveDatabasePath(env));
  if (!bound || isSameSyncAccount(bound, { serverUrl, ...account })) return;
  const movedServer =
    bound.serverUrl !== serverUrl &&
    (bound.accountId === account.accountId ||
      (bound.identity !== undefined && bound.identity === account.identity));
  if (movedServer) return;
  throw new Error(
    `This machine already holds work synced from ${bound.identity ?? bound.accountId}. ${ACCOUNT_CONFLICT_GUIDANCE}`,
  );
}

/** Commit with no await points. Failure rolls back already-written files; a
 * crash can leave a binding before credentials, never credentials before a binding. */
export function commitAccountCredentials(
  env: Env,
  serverUrl: string,
  account: SyncAccount,
  accessToken: string,
): void {
  assertStoreAccount(env, serverUrl, account);
  const databasePath = resolveDatabasePath(env);
  const bound = readSyncIdentity(databasePath);
  if (!bound || bound.serverUrl !== serverUrl) {
    // Cursors and revisions belong to the server that issued them. Before the
    // writes, so a crash can only cost a full download.
    const store = openTraceStore(databasePath);
    try {
      store.resetSync();
    } finally {
      store.close();
    }
  }
  const writes = [
    {
      path: resolveSyncIdentityPath(databasePath),
      write: () => writeSyncIdentity(databasePath, { serverUrl, ...account }),
    },
    {
      path: resolveAuthTokenPath(env),
      write: () => writeAuthToken(env, { accessToken }),
    },
  ];
  // Snapshot every file before the first mutation; unreadable is never absent.
  const snapshots = writes.map(({ path }) => {
    try {
      return readFileSync(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  });
  let attempted = 0;
  try {
    for (const entry of writes) {
      attempted++;
      entry.write();
    }
  } catch (error) {
    const failures: unknown[] = [];
    for (let i = attempted - 1; i >= 0; i--) {
      const entry = writes[i]!;
      const previous = snapshots[i]!;
      try {
        if (previous === null) rmSync(entry.path, { force: true });
        else {
          const temporary = `${entry.path}.${process.pid}.rollback`;
          writeFileSync(temporary, previous, { mode: 0o600 });
          renameSync(temporary, entry.path);
        }
      } catch (rollback) {
        failures.push(rollback);
      }
    }
    if (failures.length)
      throw new AggregateError(
        [error, ...failures],
        "Credential commit failed and could not fully roll back. Restore this machine's credential and account-record backup before syncing.",
      );
    throw error;
  }
}

/** Whether this store synced before it recorded an account, so nothing on this
 * machine says whose work it holds. */
export function hasUnknownSyncHistory(env: Env): boolean {
  const databasePath = resolveDatabasePath(env);
  if (readSyncIdentity(databasePath)) return false;
  const store = openTraceStore(databasePath);
  try {
    return store.syncCursor("rows") !== null;
  } finally {
    store.close();
  }
}

export const UNKNOWN_ACCOUNT_MESSAGE =
  "This machine holds work that was synced before, and has no record of which account it belongs to. Run eqnx login in a terminal to confirm it is yours.";
