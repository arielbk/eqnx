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
  ServerUnreachableError,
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
    if (
      error instanceof AccountNotOpenError ||
      error instanceof ServerUnreachableError
    ) {
      throw error;
    }
    throw new Error(
      "Could not confirm which account signed in, because the sync server had a problem. Try again later.",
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

/** Refuse an account other than the one this store already syncs with. */
export function assertStoreAccount(
  env: Env,
  serverUrl: string,
  account: SyncAccount,
): void {
  const bound = readSyncIdentity(resolveDatabasePath(env));
  if (
    !bound ||
    bound.serverUrl !== serverUrl ||
    isSameSyncAccount(bound, { serverUrl, ...account })
  ) {
    return;
  }
  throw new Error(
    `This machine already holds work synced from ${bound.identity ?? bound.accountId}. ${ACCOUNT_CONFLICT_GUIDANCE}`,
  );
}

/**
 * What to ask before this store's work may go to `account`, or null when the
 * record already says it is that account's. A server at a new address may have
 * issued new ids; only the exact id counts as the same account, because a name
 * or email can be reused by someone else.
 */
export function ownershipQuestion(
  env: Env,
  serverUrl: string,
  account: SyncAccount,
): string | null {
  const name = account.identity ?? account.accountId;
  const bound = readSyncIdentity(resolveDatabasePath(env));
  if (!bound) {
    return hasSyncHistory(env)
      ? `The tasks on this machine were synced before, and there is no record of the account they belong to. Sync them to ${name}?`
      : null;
  }
  if (bound.serverUrl === serverUrl || bound.accountId === account.accountId) {
    return null;
  }
  return `The tasks on this machine were synced as ${bound.identity ?? bound.accountId} on ${bound.serverUrl}. This is a different server, and it does not recognise that account. Sync them to ${name}?`;
}

/** Commit with no await points. Failure rolls back already-written files; a
 * crash can leave a binding before credentials, never credentials before a binding. */
export function commitAccountCredentials(
  env: Env,
  serverUrl: string,
  account: SyncAccount,
  accessToken: string,
  { confirmed = false }: { confirmed?: boolean } = {},
): void {
  assertStoreAccount(env, serverUrl, account);
  if (!confirmed && ownershipQuestion(env, serverUrl, account)) {
    throw new Error(UNCONFIRMED_ACCOUNT_MESSAGE);
  }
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

function hasSyncHistory(env: Env): boolean {
  const store = openTraceStore(resolveDatabasePath(env));
  try {
    return store.syncCursor("rows") !== null;
  } finally {
    store.close();
  }
}

export const UNCONFIRMED_ACCOUNT_MESSAGE =
  "This machine holds work that was synced before, and nothing here shows that it belongs to this account. Run eqnx login in a terminal to confirm it is yours.";
