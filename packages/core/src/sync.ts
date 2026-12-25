import type { SessionTool } from "./types.ts";

/** The parts of a task that merge on their own clock. `project` covers the
 * root path, remote URL and root commit together. */
export type SyncTaskField =
  | "title"
  | "description"
  | "archivedAt"
  | "pinnedAt"
  | "project";

export const SYNC_TASK_FIELDS: readonly SyncTaskField[] = [
  "title",
  "description",
  "archivedAt",
  "pinnedAt",
  "project",
];

export type SyncTaskRow = {
  id: string;
  title: string;
  slug: string;
  createdAt: string;
  // Null for a task that belongs to no project yet, such as one started in
  // chat. It takes a project when a coding session picks it up.
  projectRoot: string | null;
  // Optional on the wire: the project's git identity, used on merge to attach
  // the task to an existing local project even when projectRoot is a path
  // from another machine. Rows from older clients omit them and fall back to
  // path-based project resolution.
  projectRemoteUrl?: string | null;
  projectRootCommit?: string | null;
  archivedAt: string | null;
  description: string | null;
  // Optional on the wire: rows from clients predating pin sync omit it, and
  // absent merges as unpinned.
  pinnedAt?: string | null;
  updatedAt: string;
  machineId: string;
  // When each field last changed, as ISO times. A missing entry falls back to
  // `updatedAt`, which is always the newest of them.
  fieldUpdatedAt?: Partial<Record<SyncTaskField, string>>;
};

/** Who last changed a synced doc. */
export type SyncDocAuthor = {
  kind: "machine" | "chat" | "board";
  label: string;
};

export type SyncDoc = {
  taskId: string;
  /** Relative to the task's docs folder, with `/` separators. */
  path: string;
  title: string | null;
  description: string | null;
  mediaType: string;
  /** `base64` only for content that is not text. */
  encoding: "utf8" | "base64";
  /** Empty when the doc was removed. */
  content: string;
  /** Assigned by the server: 1 on first write, +1 per accepted write. */
  revision: number;
  removed: boolean;
  changedBy: SyncDocAuthor;
  /** Server time. */
  updatedAt: string;
  /** When the file itself was last modified, never later than server time. */
  modifiedAt: string;
};

export type SyncDocWrite = Pick<
  SyncDoc,
  | "taskId"
  | "path"
  | "title"
  | "description"
  | "mediaType"
  | "encoding"
  | "content"
  | "removed"
> & {
  /** The revision this write started from; null means "I believe this path is new". */
  baseRevision: number | null;
  /** The file's own modified time. A write differing only in this is identical. */
  modifiedAt?: string;
};

export type SyncDocWriteResult =
  | { taskId: string; path: string; status: "saved"; revision: number }
  | { taskId: string; path: string; status: "conflict"; current: SyncDoc }
  | {
      taskId: string;
      path: string;
      status: "rejected";
      reason: "invalid-path" | "too-large" | "unknown-task" | "invalid-content";
      message: string;
    };

export type SyncDocsPage = { docs: SyncDoc[]; cursor: string; more: boolean };

export type SyncSessionRow = {
  id: string;
  transcriptPath: string;
  tool: SessionTool;
  model: string | null;
  title: string | null;
  taskId: string | null;
  parentSessionId: string | null;
  origin: "root" | "subagent" | "spawned";
  subagentType: string | null;
  agentId: string | null;
  createdAt: string;
  inputTokens: number;
  outputTokens: number;
  cacheCreationInputTokens: number;
  cacheReadInputTokens: number;
  totalTokens: number;
  updatedAt: string;
  machineId: string;
  // Optional on the wire: historical last-worked-on Git labels. Rows from
  // clients predating this field omit them. Absolute worktree paths stay
  // machine-local and never appear here.
  gitBranch?: string | null;
  gitWorktreeLabel?: string | null;
  // Optional on the wire: the machine the session ran on, which unlike
  // `machineId` never moves. Rows from clients predating it omit it.
  originMachineId?: string | null;
};

export type SyncPayload = {
  tasks: SyncTaskRow[];
  sessions: SyncSessionRow[];
  // The server's watermark for this response: an opaque token the client
  // stores and replays as the next pull's `since`. It is whatever the server
  // computed over the user's rows, never something derived from the rows
  // below — an empty response still has to advance it. Absent when the server
  // predates incremental pull, in which case the response is full state.
  cursor?: string;
};

/** A doc whose cloud version is saved beside the local one until someone
 * combines them and deletes the saved copy. */
export type SyncDocConflict = {
  taskId: string;
  /** The doc, relative to the task's docs folder. */
  path: string;
  /** The saved cloud version, relative to the same folder. */
  conflictPath: string;
  /** True when the cloud removed the doc, so the saved file is a note. */
  removedInCloud: boolean;
};

/** A doc that could not be synced, and why, in words for the user. */
export type SyncDocProblem = { taskId: string; path: string; message: string };

/**
 * What this machine remembers about one doc between syncs: the last cloud
 * revision it saw and what that revision held. Comparing the file with it is
 * how a local edit, a local removal and a conflict are told apart.
 */
export type SyncDocRecord = {
  taskId: string;
  path: string;
  /** The last cloud revision seen; 0 when none has been. */
  revision: number;
  /** Hash of that revision's content; null when it was a removal. */
  contentHash: string | null;
  /** The prose stamp that revision carried, for a State Document. */
  stamp: string | null;
  title: string | null;
  description: string | null;
  removed: boolean;
  /** Hash of a write whose answer has not been seen, to recognise it later. */
  sentHash: string | null;
  /** Set while the cloud version waits beside the local one. */
  conflictPath: string | null;
  /** The server holds this doc as conflicted until its next accepted write, so
   * one is owed even when nothing differs. */
  resend: boolean;
  /** Set when a pull found the conflict, so the server has not refused
   * anything and does not know. It is told by sending the local version on
   * this, its outdated base: a revision, or 0 for none. */
  refusedBase: number | null;
};

/** The local side of doc sync: the docs on disk plus what is remembered. */
export interface SyncDocumentStore {
  /** Get ready to pull. */
  prepare(): void;
  /** Take in cloud docs. `deferred` ones must be offered again later. */
  apply(docs: SyncDoc[]): { pulled: number; deferred: number };
  /** After the last page: bring anything derived from the docs up to date. */
  finish(): void;
  /** Batches of local changes, each small enough for one request. */
  pending(): Iterable<SyncDocWrite[]>;
  /** Take in the server's answers. True when something is left to send. */
  settle(
    writes: SyncDocWrite[],
    results: SyncDocWriteResult[],
  ): { saved: number; pulled: number; retry: boolean };
  conflicts(): SyncDocConflict[];
  problems(): SyncDocProblem[];
}

/**
 * Rows and documents are pulled from separate endpoints over separate tables,
 * so each keeps its own watermark. Merging them into one would hold both back
 * to whichever endpoint lagged, and silently skip the rows in between.
 */
export type SyncCursorScope = "rows" | "documents";

export interface SyncStore {
  syncSnapshot(): SyncPayload;
  mergeSyncPayload(payload: SyncPayload): { pulled: number };
  /**
   * The last cursor the server handed this machine for `scope`, or null when
   * it has never seen one. Null means "pull everything": dropping the stored
   * cursor is the full-resync escape hatch.
   */
  syncCursor(scope: SyncCursorScope): string | null;
  setSyncCursor(scope: SyncCursorScope, cursor: string): void;
}

export interface SyncTransport {
  push(payload: SyncPayload): Promise<{ accepted: number }>;
  pull(since?: string): Promise<SyncPayload>;
  pushDocs(writes: SyncDocWrite[]): Promise<SyncDocWriteResult[]>;
  pullDocs(since?: string): Promise<SyncDocsPage>;
}

export function compareSyncRows(
  left: Pick<SyncTaskRow, "updatedAt" | "machineId">,
  right: Pick<SyncTaskRow, "updatedAt" | "machineId">,
): number {
  const timestamp = left.updatedAt.localeCompare(right.updatedAt);
  return timestamp || left.machineId.localeCompare(right.machineId);
}

/** When `field` last changed on `row`. */
export function syncFieldTime(row: SyncTaskRow, field: SyncTaskField): string {
  return row.fieldUpdatedAt?.[field] ?? row.updatedAt;
}

/**
 * Combine two copies of one task, field by field: the newer time wins and
 * `machineId` breaks ties, so a rename here never undoes a pin made elsewhere.
 * A missing project never replaces a known one. `stored` supplies what does not
 * merge (its slug and creation date) and wins an exact tie.
 */
export function mergeSyncTaskRows(
  stored: SyncTaskRow,
  incoming: SyncTaskRow,
): SyncTaskRow {
  const winner = (field: SyncTaskField): SyncTaskRow => {
    if (field === "project" && !stored.projectRoot !== !incoming.projectRoot) {
      return stored.projectRoot ? stored : incoming;
    }
    const comparison = compareSyncRows(
      {
        updatedAt: syncFieldTime(incoming, field),
        machineId: incoming.machineId,
      },
      { updatedAt: syncFieldTime(stored, field), machineId: stored.machineId },
    );
    return comparison > 0 ? incoming : stored;
  };
  const newest = compareSyncRows(incoming, stored) > 0 ? incoming : stored;
  const project = winner("project");
  return {
    ...stored,
    title: winner("title").title,
    description: winner("description").description,
    archivedAt: winner("archivedAt").archivedAt,
    pinnedAt: winner("pinnedAt").pinnedAt ?? null,
    projectRoot: project.projectRoot || null,
    projectRemoteUrl: project.projectRemoteUrl ?? null,
    projectRootCommit: project.projectRootCommit ?? null,
    updatedAt: newest.updatedAt,
    machineId: newest.machineId,
    fieldUpdatedAt: Object.fromEntries(
      SYNC_TASK_FIELDS.map((field) => [
        field,
        syncFieldTime(winner(field), field),
      ]),
    ),
  };
}

export type SyncResult = {
  pushed: number;
  pulled: number;
  docs?: {
    pushed: number;
    pulled: number;
    /** Cloud docs this machine could not take yet; the next sync retries. */
    deferred: number;
    conflicts: SyncDocConflict[];
    problems: SyncDocProblem[];
  };
};

// Conflicting answers can leave something new to send (a label merged with the
// cloud's). A few rounds settle that; anything left waits for the next sync.
const MAX_PUSH_ROUNDS = 3;

/**
 * Bring this machine and the server into agreement. Pulling comes first, so an
 * edit made elsewhere is known before local docs are sent over it. With
 * `direction: "pull"` nothing is sent.
 */
export async function synchronize(
  store: SyncStore,
  transport: SyncTransport,
  documents?: SyncDocumentStore,
  options: {
    direction?: "both" | "pull";
    /** Rows are in; docs are next. */
    onDocuments?: () => void;
    /** Everything pulled is on disk and nothing has been sent. */
    onPulled?: () => void;
  } = {},
): Promise<SyncResult> {
  const payload = await transport.pull(store.syncCursor("rows") ?? undefined);
  const { pulled } = store.mergeSyncPayload(payload);
  // Only after the merge landed, and only when the server actually sent one:
  // a server that predates incremental pull answers with full state and no
  // cursor, and must leave the watermark exactly where it was.
  if (payload.cursor !== undefined) store.setSyncCursor("rows", payload.cursor);

  const docs = { pushed: 0, pulled: 0, deferred: 0 };
  if (documents) {
    options.onDocuments?.();
    documents.prepare();
    try {
      let since = store.syncCursor("documents") ?? undefined;
      for (;;) {
        const page = await transport.pullDocs(since);
        const applied = documents.apply(page.docs);
        docs.pulled += applied.pulled;
        docs.deferred += applied.deferred;
        // Once anything is deferred the saved cursor stays put, so the server
        // offers it again. Later pages still land.
        if (docs.deferred === 0) store.setSyncCursor("documents", page.cursor);
        if (!page.more) break;
        if (page.cursor === since) {
          throw new Error("the sync server repeated a page of docs");
        }
        since = page.cursor;
      }
    } finally {
      documents.finish();
    }
  }
  options.onPulled?.();

  let pushed = 0;
  if (options.direction !== "pull") {
    pushed = (await transport.push(store.syncSnapshot())).accepted;
    for (let round = 0; documents && round < MAX_PUSH_ROUNDS; round += 1) {
      let retry = false;
      try {
        for (const writes of documents.pending()) {
          const settled = documents.settle(
            writes,
            await transport.pushDocs(writes),
          );
          docs.pushed += settled.saved;
          docs.pulled += settled.pulled;
          retry ||= settled.retry;
        }
      } finally {
        documents.finish();
      }
      if (!retry) break;
    }
  }

  return {
    pushed,
    pulled,
    ...(documents
      ? {
          docs: {
            ...docs,
            conflicts: documents.conflicts(),
            problems: documents.problems(),
          },
        }
      : {}),
  };
}
