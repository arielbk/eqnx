import type { ParsedStateMd } from "./state-parser.ts";
import type { ProjectFingerprints } from "./project-fingerprint.ts";
import type {
  SyncCursorScope,
  SyncDocAuthor,
  SyncDocRecord,
  SyncPayload,
} from "./sync.ts";

export type Project = {
  id: string;
  slug: string;
  remoteUrl: string | null;
  rootCommit: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ProjectResolution = {
  kind: "known" | "linked" | "created";
  project: Project;
  collisionHint?: {
    duplicateSlug: string;
    canonicalSlug: string;
  };
};

export type ProjectMergeResult = {
  duplicateSlug: string;
  canonicalSlug: string;
  tasksMoved: number;
  rootsMoved: number;
  fingerprintsAdded: Array<"remote URL" | "root commit">;
};

export type Task = {
  id: string;
  title: string;
  slug: string;
  createdAt: string;
  projectRoot: string;
  projectId: string;
  archivedAt: string | null;
  pinnedAt: string | null;
  // Optional agent-authored summary; absent on tasks created without one.
  description?: string;
};

// The active task for a session/project, resolved by `resolveActiveTask`.
// `bound` — the session is already assigned to this (unarchived) task. `re-enter`
// — the session is unbound but the project has a most-recent unarchived task to
// offer. `none` — nothing to bind to yet.
export type ActiveTask =
  | { kind: "bound"; task: Task }
  | { kind: "re-enter"; task: Task }
  | { kind: "none" };

// The single source of the tool axis: the schema enum, runtime validation, and
// CLI flag parsing all derive from this list, so adding a tool is a one-line
// change here plus a Drizzle migration.
export const SESSION_TOOLS = ["claude", "codex", "cursor", "copilot"] as const;
export type SessionTool = (typeof SESSION_TOOLS)[number];

export function isSessionTool(value: string): value is SessionTool {
  return (SESSION_TOOLS as readonly string[]).includes(value);
}

/** `claude|codex|…`, for usage strings that offer the tool as a flag value. */
export const SESSION_TOOL_CHOICES = SESSION_TOOLS.join("|");

/** The one rejection message for an unrecognized tool, in every layer. */
export const INVALID_SESSION_TOOL = `Session tool must be ${
  SESSION_TOOLS.slice(0, -1).join(", ")
}, or ${SESSION_TOOLS.at(-1)}`;

export type SessionOrigin = "root" | "subagent" | "spawned";

export type Session = {
  id: string;
  transcriptPath: string;
  tool: SessionTool;
  model: string | null;
  title: string | null;
  taskId: string | null;
  parentSessionId: string | null;
  origin: SessionOrigin;
  subagentType: string | null;
  agentId: string | null;
  createdAt: string;
  updatedAt?: string;
  // The row's last writer — sync metadata, not where the session ran.
  machineId?: string;
  // The machine the session ran on, and so where its transcript lives.
  originMachineId?: string;
  tokenTotals: TokenTotals;
  // Live context-window occupancy when the tool exposes it (Cursor/Codex).
  // Refreshed from the source transcript when the session is read.
  contextTokens?: ContextTokens | null;
  gitBranch?: string;
  gitWorktreeLabel?: string;
  gitWorktreePath?: string;
};

export type TaskDoc = {
  taskId: string;
  path: string;
  createdAt: string;
  // Optional explicit title; absent on docs registered without one. When
  // present it wins the resolved-title fallback chain over a parsed H1 or the
  // filename across the manifest, viewer, and timeline surfaces.
  title?: string;
  // Optional one-line description; absent on docs registered without one. It is
  // the source of truth the state.md manifest footer renders from.
  description?: string;
  // Present when the doc was promoted into the project repo: `path` is then
  // the repo file (resolved on this machine), and the pointer left in the
  // task's docs dir is what keeps it listed and what sync carries.
  promoted?: PromotedDoc;
  // Only the sync server says these: when it began keeping two versions of the
  // doc, and who changed it last.
  conflictedAt?: string | null;
  changedBy?: SyncDocAuthor | null;
};

export type PromotedDoc = {
  /** Where the doc lives, relative to the project root, POSIX-separated. */
  repoPath: string;
  /** The pointer file in the task's docs dir. */
  pointerPath: string;
  /** The repo file is not on this machine (not pulled, other branch, no checkout). */
  missing: boolean;
  /**
   * Set when the task's own checkout lacks the file and it was found in this
   * other checkout of the project instead (a worktree on another branch, a
   * second clone). It may be a different version, so it is read-only here.
   */
  otherCheckout?: string;
};

export type MoveTaskDocOptions = {
  /** The document's destination storage location. */
  to: "repo" | "task";
  /** Repository-relative destination for `to: "repo"`; defaults to `docs/<name>`. */
  repoPath?: string;
};

// Optional metadata captured alongside a doc registration. Both fields are
// absent on docs added without them; empty/whitespace values normalize away.
export type AddTaskDocOptions = {
  title?: string;
  description?: string;
};

// A field-level update to a registered (or about-to-be-inserted) doc. Each
// field is tri-state: `undefined` leaves the stored value untouched, `null`
// (or an empty/whitespace string) clears it to NULL, and a non-empty string
// sets it. At least one field should be present at the call site.
export type UpdateTaskDocOptions = {
  title?: string | null;
  description?: string | null;
  // Only consulted when the row does not exist yet: the timestamp the row is
  // created with. Sync passes the source machine's file date so a pulled doc
  // is not reported as having been written the moment it landed here.
  createdAt?: string;
};

export type TokenTotals = {
  inputTokens: number;
  outputTokens: number;
  cacheCreationInputTokens: number;
  cacheReadInputTokens: number;
  totalTokens: number;
};

export type SessionTokenRefreshChange = {
  id: string;
  tool: SessionTool;
  before: { tokenTotals: TokenTotals; model: string | null };
  after: { tokenTotals: TokenTotals; model: string | null };
};

export type SessionTokenRefreshCounts = {
  healed: number;
  unchanged: number;
  unhealable: number;
  changes: SessionTokenRefreshChange[];
};

// Current context-window occupancy for a session — a live snapshot, not
// cumulative spend. Cursor and Codex expose it, so it remains optional for
// tools and transcript formats that do not.
export type ContextTokens = {
  used: number;
  limit: number;
};

export type TaskTimelineItem =
  | {
      type: "session";
      createdAt: string;
      session: Session;
      sessionName: string | null;
      /** The session ran on a different machine than this store's. */
      fromAnotherMachine: boolean;
    }
  | {
      type: "doc";
      createdAt: string;
      doc: TaskDoc;
      /** File size on disk in bytes, or null when the file can't be stat'd. */
      sizeBytes: number | null;
      /** Local file mtime in ISO format. Omitted when the file isn't available. */
      modifiedAt?: string;
    };

export type TaskTimeline = {
  task: Task & { projectSlug: string };
  items: TaskTimelineItem[];
  tokenTotals: TokenTotals;
  lastActivityAt: string;
  /** The sync server also says who changed it last. */
  state?: ParsedStateMd & { changedBy?: SyncDocAuthor | null };
  /**
   * When the state.md prose was written: the time stamped by `state reflect`,
   * falling back to the file's mtime for State Documents written before stamps
   * carried one. Never the mtime alone — EQNX's own footer bookkeeping moves
   * that without the prose changing.
   */
  stateUpdatedAt?: string;
  /** Historical Git labels from the newest task session that recorded them. */
  lastWorkedOn?: LastWorkedOn;
  /** The tool and model of the session that wrote the current state prose. */
  stateAuthor?: StateAuthor;
  /**
   * True when the task's docs have changed since state.md's prose last
   * reflected them (or the prose was never written). Present only when the
   * task has at least one non-state doc to reflect on.
   */
  stateStale?: boolean;
  /** Present only when a doc was changed here and in the cloud at once. */
  conflicts?: TaskDocConflict[];
  /**
   * Present (and true) only when the task looks done and EQNX suggests
   * archiving it — see `suggestsArchive`. Never acted on automatically.
   */
  archiveSuggested?: true;
};

export type TaskSummary = Task & {
  projectSlug: string;
  lastActivityAt: string;
  tokenTotals: TokenTotals;
  agentTools: SessionTool[];
  hasDocs: boolean;
  /** Plain text from the State Document, read locally and never stored on a task. */
  nextStep?: string;
  /** Present only when EQNX suggests archiving; see `suggestsArchive`. */
  archiveSuggested?: true;
};

export type GitWorkContext = {
  branch?: string;
  worktreeLabel?: string;
  localPath?: string;
};

/** A doc changed here and in the cloud since they last agreed. The local file
 * is untouched and unsynced until the saved cloud version is deleted. */
export type TaskDocConflict = {
  /** Absolute path of the local doc. */
  path: string;
  /** Absolute path of the saved cloud version (or a note, when removed). */
  conflictPath: string;
  removedInCloud: boolean;
};

export type LastWorkedOn = {
  branch?: string;
  worktree?: string;
};

// Who wrote the living state file: the tool (and model, when recorded) of the
// session that authored the `state.md` prose currently on disk. Attribution is
// resolved against the file's timestamp, so it never credits the session that
// is merely reading it back.
export type StateAuthor = {
  tool: SessionTool;
  model?: string;
};

// A document index entry: metadata an agent reads to decide what to open, not
// the document itself. The title is always resolved (explicit title → first H1
// → filename); a description is carried only when the doc actually has one.
export type ReEntryManifestDoc = {
  path: string;
  title: string;
  description?: string;
  promoted?: Pick<PromotedDoc, "repoPath" | "missing" | "otherCheckout">;
};

// The one session pointer the manifest carries: the latest session associated
// with the task. The manifest is built before the entering session is
// registered, so this is always the *prior* session, never the current one.
export type ReEntryManifestSession = {
  id: string;
  transcriptPath: string;
  tool: SessionTool;
  model: string | null;
  createdAt: string;
};

export type ReEntryManifest = {
  task: Pick<Task, "id" | "title" | "projectRoot" | "description">;
  taskDocsDir: string;
  // The living state file is a pointer, not an index entry — it is read first
  // and in full, so it needs no title or description to be chosen from a list.
  state?: { path: string };
  docs: ReEntryManifestDoc[];
  /** Present only when a doc was changed here and in the cloud at once. */
  conflicts?: TaskDocConflict[];
  lastSession?: ReEntryManifestSession;
  lastWorkedOn?: LastWorkedOn;
  /** Present only when the task looks done; the agent may offer to archive. */
  archiveSuggested?: true;
};

export type RegisterSessionInput = {
  id: string;
  transcriptPath: string;
  tool: SessionTool;
  model?: string | null;
  title?: string | null;
  parentSessionId?: string | null;
  origin?: SessionOrigin;
  subagentType?: string | null;
  agentId?: string | null;
  tokenTotals?: Partial<TokenTotals>;
};

export type SetSessionParentInput = {
  id: string;
  parentSessionId: string;
  origin: SessionOrigin;
  tool?: SessionTool;
  transcriptPath?: string;
  subagentType?: string | null;
};

export type TaskStore = {
  createTask(title: string, projectRoot?: string, description?: string): Task;
  getTask(id: string): Task | null;
  getTaskByRef(ref: string): Task | null;
  getProject(id: string): Project | null;
  getProjectBySlug(slug: string): Project | null;
  getProjectByFingerprint(fingerprints: ProjectFingerprints): Project | null;
  getProjectByRoot(rootPath: string): Project | null;
  getProjectRoot(projectId: string): string | null;
  resolveProject(rootPath: string): ProjectResolution;
  mergeProjects(
    duplicateSlug: string,
    canonicalSlug: string,
  ): ProjectMergeResult;
  getSession(id: string): Session | null;
  listTasks(): Task[];
  listTaskSummaries(): TaskSummary[];
  resolveActiveTask(sessionId: string, projectRoot: string): ActiveTask;
  updateTaskTitle(ref: string, title: string): Task;
  updateTaskDescription(ref: string, description: string): Task;
  archiveTask(ref: string): Task;
  unarchiveTask(ref: string): Task;
  // Record that the user declined the "looks done — archive?" suggestion.
  // Never archives; machine-local, so it does not touch the sync clock.
  dismissArchiveSuggestion(ref: string): Task;
  /**
   * Give a task that belongs to no project the one a session is working in. A
   * task that already has a project is returned unchanged.
   */
  attachTaskToProject(ref: string, projectRoot: string): Task;
  pinTask(ref: string): Task;
  unpinTask(ref: string): Task;
  registerSession(input: RegisterSessionInput): Session;
  setSessionParent(input: SetSessionParentInput): Session;
  assignSession(
    sessionId: string,
    taskId: string,
    gitContext?: GitWorkContext,
  ): Session;
  // Re-sample where a session's work is landing, leaving its binding alone.
  // Null for an unknown id: this runs on hook paths where bookkeeping must
  // never break the turn.
  recordSessionWorkContext(
    sessionId: string,
    gitContext: GitWorkContext,
  ): Session | null;
  listUnassignedSessions(): Session[];
  listSessionsForTask(taskId: string): Session[];
  // Where every task-bound session's transcript was recorded, oldest first.
  // Reads rows only — unlike the session lists, it never opens a transcript.
  listBoundTranscripts(): Pick<Session, "id" | "tool" | "transcriptPath">[];
  refreshSessionTokens(options?: {
    tool?: SessionTool;
    dryRun?: boolean;
  }): SessionTokenRefreshCounts;
  getTaskTimeline(taskId: string): TaskTimeline | null;
  getReEntryManifest(taskId: string): ReEntryManifest | null;
  addTaskDoc(
    taskId: string,
    path: string,
    options?: AddTaskDocOptions,
  ): TaskDoc;
  updateTaskDoc(
    taskId: string,
    path: string,
    options: UpdateTaskDocOptions,
  ): TaskDoc;
  listDocsForTask(taskId: string): TaskDoc[];
  // Move a task doc into the project repo and leave a pointer in its place.
  moveTaskDoc(
    taskId: string,
    path: string,
    options: MoveTaskDocOptions,
  ): TaskDoc;
  removeTaskDoc(taskId: string, path: string): void;
  syncSnapshot(): SyncPayload;
  /**
   * A cheap stand-in for {@link syncSnapshot}: tasks (with their docs' titles)
   * and sessions, each as one string that moves whenever something there does.
   */
  syncFingerprint(): { tasks: string; sessions: string };
  /** Forget a cursor, so the next pull asks for everything. */
  clearSyncCursor(scope: SyncCursorScope): void;
  /** Forget everything learned from a sync server, keeping all local work. */
  resetSync(): void;
  listDocSyncRecords(taskId?: string): SyncDocRecord[];
  saveDocSyncRecord(record: SyncDocRecord): void;
  deleteDocSyncRecord(taskId: string, path: string): void;
  /**
   * Docs of a task whose cloud version is waiting beside the local one. A
   * deleted conflict file is a resolved conflict, even before the next sync.
   */
  listDocConflicts(taskId: string): TaskDocConflict[];
  /**
   * Take the right to sync this store, so two processes never send the same
   * edit at once and mistake each other for another machine. A holder that has
   * died, or has held it too long to be alive, is replaced.
   */
  acquireSyncLock(
    pid: number,
    options: {
      isAlive: (pid: number) => boolean;
      now: number;
      maxAgeMs: number;
    },
  ): boolean;
  releaseSyncLock(pid: number): void;
  /**
   * The server-assigned watermark this machine last pulled up to, or null when
   * it has never been given one. Opaque to the client — it is stored and
   * replayed verbatim, never compared or incremented locally.
   */
  syncCursor(scope: SyncCursorScope): string | null;
  setSyncCursor(scope: SyncCursorScope, cursor: string): void;
  mergeSyncPayload(payload: SyncPayload): { pulled: number };
  close(): void;
  getMachineId(): string;
};
