import {
  computeStateFreshness,
  docConflictPath,
  hasProseBody,
  isInternalDocPath,
  isSystemDocPath,
  readProseStamp,
  renderProseMarker,
  resolveTaskDocsDir,
  splitStateDocument,
  stampStateDocumentProse,
  STATE_DOCUMENT_FILENAME,
  SYNC_DOC_MAX_BYTES,
  SYNC_REQUEST_MAX_BYTES,
  SYNC_TEMPORARY_PREFIX,
  syncDocMediaType,
  syncDocPathProblem,
  type SyncDoc,
  type SyncDocConflict,
  type SyncDocProblem,
  type SyncDocRecord,
  type SyncDocumentStore,
  type SyncDocWrite,
  type SyncDocWriteResult,
  type Task,
} from "@trace/core";
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { buildManifestEntries, reconcileStateFooter } from "./state-footer.ts";
import type { Store } from "./seam.ts";

/**
 * The docs half of sync: every file in a task's docs folder against its own
 * cloud revision.
 *
 * One rule decides everything here: no version is ever lost. A file is only
 * overwritten or deleted when it still holds exactly what the last seen cloud
 * revision held. Anything else a pull would replace is a conflict: the local
 * file is left alone, the cloud version is saved beside it, and the doc stops
 * syncing until that saved copy is deleted.
 */

// Room for the envelope around the writes, under the request limit.
const BATCH_BYTES = SYNC_REQUEST_MAX_BYTES - 512 * 1024;
const BATCH_WRITES = 100;
/** `sentHash` of a removal, which has no content to hash. */
const SENT_REMOVAL = "removed";

/** What identifies a doc's content. A State Document counts only its prose:
 * its docs footer is each machine's own, and its stamp is kept apart so a
 * re-stamp never reads as an edit to the words. */
type Content = {
  hash: string;
  stamp: string | null;
  /** A State Document EQNX created and nobody has written in. */
  scaffold: boolean;
};

type Labels = { title: string | null; description: string | null };

type LocalDoc =
  | { kind: "absent" }
  // Something at the path that is not a plain file of this folder.
  | { kind: "blocked"; reason: string }
  | ({ kind: "file"; absolute: string; raw: Buffer } & Content);

/** Problems worth another try, as opposed to a doc that can never be taken. */
class DocUnavailableError extends Error {}

export class FileSystemDocumentStore implements SyncDocumentStore {
  private readonly store: Store;
  private readonly databasePath: string;
  readonly #problems = new Map<string, SyncDocProblem>();
  /** Tasks whose docs a pull changed, for the footer. */
  readonly #touched = new Set<string>();
  /** Tasks whose prose was just written away from any machine, and when. */
  readonly #restamp = new Map<string, string>();

  constructor(store: Store, databasePath: string) {
    this.store = store;
    this.databasePath = databasePath;
  }

  /**
   * A docs folder that has gone missing whole was not edited away doc by doc:
   * a lost disk or a cleaned-up store must never empty the cloud. Forget what
   * was synced for it, so everything is downloaded again.
   */
  prepare(): void {
    const lost = new Set<string>();
    for (const record of this.store.listDocSyncRecords()) {
      if (record.removed || record.revision === 0) continue;
      const task = this.store.getTask(record.taskId);
      if (task && !existsSync(this.#docsDir(task))) lost.add(task.id);
    }
    for (const taskId of lost) {
      for (const record of this.store.listDocSyncRecords(taskId)) {
        this.store.deleteDocSyncRecord(taskId, record.path);
      }
    }
    if (lost.size > 0) this.store.clearSyncCursor("documents");
  }

  apply(docs: SyncDoc[]): { pulled: number; deferred: number } {
    let pulled = 0;
    let deferred = 0;
    for (const doc of docs) {
      const outcome = this.#take(doc);
      if (outcome === "changed") pulled += 1;
      if (outcome === "deferred") deferred += 1;
    }
    return { pulled, deferred };
  }

  finish(): void {
    for (const taskId of this.#touched) {
      const task = this.store.getTask(taskId);
      if (!task) continue;
      try {
        this.#refreshState(task, this.#restamp.get(taskId));
      } catch (error) {
        this.#problem(taskId, STATE_DOCUMENT_FILENAME, messageOf(error));
      }
    }
    this.#touched.clear();
    this.#restamp.clear();
  }

  *pending(): Iterable<SyncDocWrite[]> {
    const writes = this.store.listTasks().flatMap((task) => this.#changes(task));
    // Content first, so a renamed doc exists under its new name before the
    // old one goes.
    writes.sort((left, right) => Number(left.removed) - Number(right.removed));

    let batch: SyncDocWrite[] = [];
    let bytes = 0;
    for (const write of writes) {
      const size = Buffer.byteLength(JSON.stringify(write)) + 1;
      if (
        batch.length > 0 &&
        (bytes + size > BATCH_BYTES || batch.length === BATCH_WRITES)
      ) {
        yield this.#sending(batch);
        batch = [];
        bytes = 0;
      }
      batch.push(write);
      bytes += size;
    }
    if (batch.length > 0) yield this.#sending(batch);
  }

  settle(
    writes: SyncDocWrite[],
    results: SyncDocWriteResult[],
  ): { saved: number; pulled: number; retry: boolean } {
    let saved = 0;
    let pulled = 0;
    let retry = false;
    writes.forEach((write, index) => {
      const result = results[index];
      if (
        !result ||
        result.taskId !== write.taskId ||
        result.path !== write.path
      ) {
        throw new Error("the sync server's answer did not match what was sent");
      }
      if (result.status === "saved") {
        saved += 1;
        const content = write.removed
          ? null
          : identify(write.path, decode(write));
        this.store.saveDocSyncRecord({
          taskId: write.taskId,
          path: write.path,
          revision: result.revision,
          contentHash: content?.hash ?? null,
          stamp: content?.stamp ?? null,
          title: write.title,
          description: write.description,
          removed: write.removed,
          sentHash: null,
          ...this.#afterSaving(write),
        });
        if (write.removed) this.#forgetLabels(write.taskId, write.path);
      } else if (result.status === "conflict") {
        if (this.#take(result.current, true) === "changed") pulled += 1;
        retry = true;
      } else {
        this.#problem(write.taskId, write.path, result.message);
      }
    });
    return { saved, pulled, retry };
  }

  conflicts(): SyncDocConflict[] {
    return this.store.listDocSyncRecords().flatMap((record) => {
      const task = this.store.getTask(record.taskId);
      return task && this.#inConflict(task, record)
        ? [
            {
              taskId: record.taskId,
              path: record.path,
              conflictPath: record.conflictPath!,
              removedInCloud: record.removed,
            },
          ]
        : [];
    });
  }

  problems(): SyncDocProblem[] {
    return [...this.#problems.values()];
  }

  // ---- Taking in a cloud doc -------------------------------------------

  /** `answer` marks a doc the server sent in reply to a write: it is current
   * whatever this machine remembers. */
  #take(doc: SyncDoc, answer = false): "changed" | "same" | "deferred" {
    const pathProblem =
      syncDocPathProblem(doc.path) ??
      (isInternalDocPath(doc.path) ? "the name is reserved" : null);
    if (pathProblem) {
      this.#problem(
        doc.taskId,
        String(doc.path),
        `the cloud sent a path this machine will not write: ${pathProblem}`,
      );
      return "same";
    }
    const task = this.store.getTask(doc.taskId);
    // Rows and docs are separate requests, so a task made between the two
    // arrives with the next pull.
    if (!task) return "deferred";
    try {
      return this.#reconcile(task, doc, answer) ? "changed" : "same";
    } catch (error) {
      this.#problem(task.id, doc.path, messageOf(error));
      return "deferred";
    }
  }

  /** Returns whether anything on this machine changed. */
  #reconcile(task: Task, doc: SyncDoc, answer: boolean): boolean {
    const record = this.#record(task.id, doc.path);
    if (record && doc.revision <= record.revision && !answer) return false;
    if (record && this.#inConflict(task, record)) {
      // The saved copy may be half-combined already, so it is never replaced.
      // Anything newer is met when the conflict is resolved.
      if (answer) this.store.saveDocSyncRecord({ ...record, refusedBase: null });
      return false;
    }

    const modifiedAt = doc.modifiedAt ?? doc.updatedAt;
    const known = record && record.revision > 0 ? record : null;
    const local = this.#local(task, doc.path, known);
    if (local.kind === "blocked") throw new DocUnavailableError(local.reason);
    const next: SyncDocRecord = {
      taskId: task.id,
      path: doc.path,
      revision: doc.revision,
      contentHash: null,
      stamp: null,
      title: doc.title,
      description: doc.description,
      removed: doc.removed,
      sentHash: null,
      conflictPath: null,
      // A refused write leaves the server holding the doc as conflicted, even
      // when its answer settles the matter here.
      resend: answer || (record?.resend ?? false),
      refusedBase: null,
    };
    const inConflict = (names: Iterable<string>, content: Buffer): true => {
      next.conflictPath = this.#saveBeside(task, names, content, modifiedAt);
      next.resend = true;
      next.refusedBase = answer ? null : (known?.revision ?? 0);
      this.store.saveDocSyncRecord(next);
      return true;
    };

    if (doc.removed) {
      if (local.kind === "absent") {
        this.store.saveDocSyncRecord(next);
        return false;
      }
      const untouched =
        known !== null && !known.removed && local.hash === known.contentHash;
      if (untouched) {
        rmSync(local.absolute);
        pruneEmptyFolders(dirname(local.absolute), this.#docsDir(task));
        this.#forgetLabels(task.id, doc.path);
        this.store.saveDocSyncRecord(next);
        this.#touched.add(task.id);
        return true;
      }
      // A file never synced from here, or put back since this machine removed
      // it, was not what the cloud removed. It goes up as a new doc.
      if (!known || known.removed || record?.sentHash === SENT_REMOVAL) {
        this.store.saveDocSyncRecord(next);
        return false;
      }
      return inConflict(
        docConflictNames(doc.path, ".md"),
        Buffer.from(removalNote(doc)),
      );
    }

    const raw = decode(doc);
    const incoming = identify(doc.path, raw);
    next.contentHash = incoming.hash;
    next.stamp = incoming.stamp;

    const accept = (write: boolean): boolean => {
      const absolute =
        local.kind === "file"
          ? local.absolute
          : join(this.#docsDir(task), ...doc.path.split("/"));
      if (write) this.#write(task, absolute, raw, modifiedAt);
      this.store.saveDocSyncRecord(next);
      const relabelled = this.#mergeLabels(task, absolute, doc, known);
      if (write || relabelled) this.#touched.add(task.id);
      if (
        write &&
        doc.path === STATE_DOCUMENT_FILENAME &&
        doc.changedBy.kind !== "machine"
      ) {
        this.#restamp.set(task.id, modifiedAt);
      }
      return write || relabelled;
    };

    // This machine's own write, whose answer was lost. Whatever is on disk
    // now, even nothing, came after it.
    if (record?.sentHash === incoming.hash) return accept(false);
    // An edit elsewhere outlives a removal here.
    if (local.kind === "absent") return accept(true);
    if (local.hash === incoming.hash) {
      return accept(
        local.stamp !== incoming.stamp &&
          stampOrder(incoming.stamp) > stampOrder(local.stamp),
      );
    }
    if (known && local.hash === known.contentHash) return accept(true);

    return inConflict(docConflictNames(doc.path), raw);
  }

  /** Each label merges on its own: a change on one side wins, and if both
   * sides changed it the local one is kept and sent. */
  #mergeLabels(
    task: Task,
    absolute: string,
    doc: SyncDoc,
    base: SyncDocRecord | null,
  ): boolean {
    const local = this.#labels(task).get(doc.path) ?? NO_LABELS;
    const pick = (field: keyof Labels) =>
      local[field] === (base?.[field] ?? null) ? doc[field] : local[field];
    const merged = { title: pick("title"), description: pick("description") };
    if (sameLabels(merged, local)) return false;
    this.store.updateTaskDoc(task.id, absolute, {
      title: merged.title ?? "",
      description: merged.description ?? "",
      createdAt: validDate(doc.modifiedAt ?? doc.updatedAt)?.toISOString(),
    });
    return true;
  }

  #refreshState(task: Task, writtenAt: string | undefined): void {
    const docsDir = this.#docsDir(task);
    const state = this.#local(task, STATE_DOCUMENT_FILENAME, null);
    if (state.kind !== "file") return;
    // Bookkeeping must not make the file look freshly written.
    const { atime, mtime } = statSync(state.absolute);
    try {
      reconcileStateFooter(this.store, this.databasePath, task);
      if (writtenAt !== undefined) this.#stampState(task, docsDir, writtenAt);
    } finally {
      utimesSync(state.absolute, atime, mtime);
    }
  }

  #stampState(task: Task, docsDir: string, writtenAt: string): void {
    // Prose written in chat or on the web reflects the docs as they are now.
    // The stamp says so here, and is not an edit to send back.
    const freshness = computeStateFreshness(
      docsDir,
      this.store.listDocsForTask(task.id),
    );
    if (freshness.needsProsePass === undefined) return;
    const stamp = {
      fingerprint: freshness.fingerprint,
      writtenAt: (validDate(writtenAt) ?? new Date()).toISOString(),
    };
    stampStateDocumentProse(
      docsDir,
      task.title,
      buildManifestEntries(this.store, this.databasePath, task),
      stamp,
    );
    const record = this.#record(task.id, STATE_DOCUMENT_FILENAME);
    if (record) {
      this.store.saveDocSyncRecord({
        ...record,
        stamp: renderProseMarker(stamp),
      });
    }
  }

  // ---- Finding local changes -------------------------------------------

  #changes(task: Task): SyncDocWrite[] {
    const writes: SyncDocWrite[] = [];
    const docsDir = this.#docsDir(task);
    const files = scan(docsDir);
    const labels = this.#labels(task);
    const records = new Map(
      this.store
        .listDocSyncRecords(task.id)
        .map((record) => [record.path, record]),
    );

    for (const path of files.keys()) {
      if (isSystemDocPath(path)) continue;
      const pathProblem = syncDocPathProblem(path);
      if (pathProblem) {
        this.#problem(task.id, path, `it cannot be synced: ${pathProblem}`);
        continue;
      }
      const record = records.get(path);
      const conflicted = record !== undefined && this.#inConflict(task, record);
      if (conflicted && record.refusedBase === null) continue;
      const known = record && record.revision > 0 ? record : null;
      let local: LocalDoc;
      try {
        local = this.#local(task, path, known);
      } catch (error) {
        this.#problem(task.id, path, messageOf(error));
        continue;
      }
      if (local.kind !== "file") continue;
      const label = labels.get(path) ?? NO_LABELS;
      if (
        known &&
        !known.removed &&
        !known.resend &&
        local.hash === known.contentHash &&
        local.stamp === known.stamp &&
        sameLabels(label, known)
      ) {
        continue;
      }
      if (local.raw.length > SYNC_DOC_MAX_BYTES) {
        this.#problem(
          task.id,
          path,
          "it is larger than 1 MiB, so it stays on this machine",
        );
        continue;
      }
      const text = decodeText(local.raw);
      writes.push({
        taskId: task.id,
        path,
        ...label,
        mediaType: syncDocMediaType(path, text !== null),
        ...(text === null
          ? { encoding: "base64", content: local.raw.toString("base64") }
          : { encoding: "utf8", content: text }),
        removed: false,
        baseRevision: conflicted
          ? record.refusedBase || null
          : (known?.revision ?? null),
        modifiedAt: statSync(local.absolute).mtime.toISOString(),
      });
    }

    // Without the folder there is nothing to say about what was removed.
    if (!existsSync(docsDir)) return writes;
    for (const record of records.values()) {
      if (record.revision === 0 || (record.removed && !record.resend)) continue;
      if (this.#inConflict(task, record)) continue;
      if (!this.#isGone(task, record)) continue;
      writes.push({
        taskId: task.id,
        path: record.path,
        ...NO_LABELS,
        mediaType: syncDocMediaType(record.path, true),
        encoding: "utf8",
        content: "",
        removed: true,
        baseRevision: record.revision,
      });
    }
    return writes;
  }

  /** Note what is about to be sent, so a lost answer is not later mistaken for
   * someone else's edit. */
  #sending(batch: SyncDocWrite[]): SyncDocWrite[] {
    for (const write of batch) {
      const record = this.#record(write.taskId, write.path);
      this.store.saveDocSyncRecord({
        ...(record ?? {
          taskId: write.taskId,
          path: write.path,
          revision: 0,
          contentHash: null,
          stamp: null,
          ...NO_LABELS,
          removed: false,
          conflictPath: null,
          resend: false,
          refusedBase: null,
        }),
        sentHash: write.removed
          ? SENT_REMOVAL
          : identify(write.path, decode(write)).hash,
      });
    }
    return batch;
  }

  // ---- The docs folder -------------------------------------------------

  #docsDir(task: Task): string {
    return resolveTaskDocsDir(this.databasePath, task.slug);
  }

  #record(taskId: string, path: string): SyncDocRecord | undefined {
    return this.store
      .listDocSyncRecords(taskId)
      .find((record) => record.path === path);
  }

  #inConflict(task: Task, record: SyncDocRecord): boolean {
    return (
      record.conflictPath !== null &&
      existsSync(join(this.#docsDir(task), ...record.conflictPath.split("/")))
    );
  }

  /** What stays on record once `write` is saved. The write that reports a
   * conflict is only ever accepted when both sides turned out alike; the saved
   * copy is still there to be deleted. */
  #afterSaving(
    write: SyncDocWrite,
  ): Pick<SyncDocRecord, "conflictPath" | "resend" | "refusedBase"> {
    const task = this.store.getTask(write.taskId);
    const record = this.#record(write.taskId, write.path);
    const conflicted = task && record && this.#inConflict(task, record);
    return {
      conflictPath: conflicted ? record.conflictPath : null,
      resend: Boolean(conflicted),
      refusedBase: null,
    };
  }

  /** Whether the user removed a synced doc. A name that differs only in case
   * may still find the renamed file here, but the old one is gone. */
  #isGone(task: Task, record: SyncDocRecord): boolean {
    const local = this.#local(task, record.path, record);
    if (local.kind !== "blocked") return local.kind === "absent";
    const name = record.path.toLowerCase();
    return [...scan(this.#docsDir(task)).keys()].some(
      (path) => path.toLowerCase() === name,
    );
  }

  #local(task: Task, path: string, known: SyncDocRecord | null): LocalDoc {
    const docsDir = this.#docsDir(task);
    const found = scan(docsDir).get(path);
    if (!found) {
      const blocked = obstacle(docsDir, path);
      return blocked ? { kind: "blocked", reason: blocked } : { kind: "absent" };
    }
    const raw = readFileSync(found);
    const content = identify(path, raw);
    // The empty State Document EQNX makes on every bind is nobody's writing.
    if (content.scaffold && content.hash !== known?.contentHash) {
      return { kind: "absent" };
    }
    return { kind: "file", absolute: found, raw, ...content };
  }

  /** Every folder on the way is checked first, because a link inside the docs
   * folder would carry the write out of it. */
  #write(
    task: Task,
    absolute: string,
    content: Buffer,
    modifiedAt: string,
  ): void {
    const docsDir = this.#docsDir(task);
    mkdirSync(docsDir, { recursive: true });
    let folder = docsDir;
    for (const segment of relative(docsDir, dirname(absolute))
      .split(sep)
      .filter(Boolean)) {
      folder = join(folder, segment);
      const stat = lstatSync(folder, { throwIfNoEntry: false });
      if (!stat) mkdirSync(folder);
      else if (!stat.isDirectory()) {
        throw new DocUnavailableError(notAFolder(relative(docsDir, folder)));
      }
    }
    const temporary = join(
      folder,
      `${SYNC_TEMPORARY_PREFIX}${randomUUID()}.tmp`,
    );
    try {
      writeFileSync(temporary, content, { flag: "wx" });
      const date = validDate(modifiedAt);
      if (date) utimesSync(temporary, date, date);
      renameSync(temporary, absolute);
    } finally {
      rmSync(temporary, { force: true });
    }
  }

  /** Save the cloud's version under the first free name, reusing an identical
   * copy left by a sync that was cut short. Returns the name. */
  #saveBeside(
    task: Task,
    names: Iterable<string>,
    content: Buffer,
    modifiedAt: string,
  ): string {
    const docsDir = this.#docsDir(task);
    const taken = new Set(
      this.store
        .listDocSyncRecords(task.id)
        .map((record) => record.conflictPath),
    );
    for (const name of names) {
      const absolute = join(docsDir, ...name.split("/"));
      const stat = lstatSync(absolute, { throwIfNoEntry: false });
      if (!stat) {
        this.#write(task, absolute, content, modifiedAt);
        return name;
      }
      if (
        !taken.has(name) &&
        stat.isFile() &&
        readFileSync(absolute).equals(content)
      ) {
        return name;
      }
    }
    throw new DocUnavailableError("no name was free for the cloud's version");
  }

  /** Titles and descriptions by synced path. A promoted doc's ride on the
   * pointer it left in the docs folder. */
  #labels(task: Task): Map<string, Labels> {
    const docsDir = this.#docsDir(task);
    const labels = new Map<string, Labels>();
    for (const doc of this.store.listDocsForTask(task.id)) {
      if (doc.title === undefined && doc.description === undefined) continue;
      const path = doc.promoted?.pointerPath ?? doc.path;
      // Older rows may hold a path relative to the docs folder.
      const inside = relative(
        docsDir,
        isAbsolute(path) ? path : resolve(docsDir, path),
      );
      if (inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
        continue;
      }
      labels.set(inside.split(sep).join("/").normalize("NFC"), {
        title: doc.title ?? null,
        description: doc.description ?? null,
      });
    }
    return labels;
  }

  #forgetLabels(taskId: string, path: string): void {
    const task = this.store.getTask(taskId);
    if (!task) return;
    this.store.removeTaskDoc(
      taskId,
      join(this.#docsDir(task), ...path.split("/")),
    );
  }

  #problem(taskId: string, path: string, message: string): void {
    this.#problems.set(`${taskId}\0${path}`, { taskId, path, message });
  }
}

const NO_LABELS: Labels = { title: null, description: null };

function sameLabels(left: Labels, right: Labels): boolean {
  return left.title === right.title && left.description === right.description;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sha256(content: string | Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

function identify(path: string, raw: Buffer): Content {
  if (path !== STATE_DOCUMENT_FILENAME) {
    return { hash: sha256(raw), stamp: null, scaffold: false };
  }
  const { prose, stamp } = splitStateDocument(raw.toString("utf8"));
  return {
    hash: sha256(prose),
    stamp: stamp ? renderProseMarker(stamp) : null,
    scaffold: stamp === null && !hasProseBody(prose),
  };
}

/** Orders two stamps on the same prose: the later one, and on a tie always the
 * same one, so two machines cannot keep trading theirs. */
function stampOrder(marker: string | null): string {
  const stamp = marker === null ? null : readProseStamp(marker);
  return stamp ? `${stamp.writtenAt ?? ""}|${stamp.fingerprint}` : "";
}

function decode(doc: Pick<SyncDoc, "encoding" | "content">): Buffer {
  return Buffer.from(doc.content, doc.encoding);
}

/** The text in `raw`, or null when it is not text. */
function decodeText(raw: Buffer): string | null {
  if (raw.includes(0)) return null;
  try {
    // The byte order mark is content too: dropping it would change the file.
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      raw,
    );
  } catch {
    return null;
  }
}

function validDate(value: string): Date | undefined {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Every doc in the folder, from its synced path to where it is on disk. Links
 * are not followed: what they point at is not this task's. */
function scan(docsDir: string): Map<string, string> {
  const files = new Map<string, string>();
  const visit = (folder: string, prefix: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = `${prefix}${entry.name}`;
      const absolute = join(folder, entry.name);
      if (entry.isDirectory()) visit(absolute, `${path}/`);
      else if (entry.isFile() && !isInternalDocPath(entry.name)) {
        files.set(path.normalize("NFC"), absolute);
      }
    }
  };
  if (existsSync(docsDir)) visit(docsDir, "");
  return new Map([...files].sort(([left], [right]) => left.localeCompare(right)));
}

/** What stands where `path` should go, when that is not a doc of the folder. */
function obstacle(docsDir: string, path: string): string | null {
  const segments = path.split("/");
  let current = docsDir;
  for (const [index, segment] of segments.entries()) {
    current = join(current, segment);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (!stat) return null;
    if (stat.isSymbolicLink()) {
      return `${segments.slice(0, index + 1).join("/")} is a link, and docs are never written through one`;
    }
    if (index < segments.length - 1 && !stat.isDirectory()) {
      return notAFolder(segments.slice(0, index + 1).join("/"));
    }
  }
  return "something else on this machine already has that name";
}

function notAFolder(path: string): string {
  return `${path} is not a folder on this machine`;
}

function pruneEmptyFolders(folder: string, docsDir: string): void {
  let current = folder;
  while (current !== docsDir && current.startsWith(docsDir + sep)) {
    try {
      rmdirSync(current);
    } catch {
      return;
    }
    current = dirname(current);
  }
}

function* docConflictNames(path: string, extension?: string): Iterable<string> {
  for (let attempt = 1; attempt <= 100; attempt += 1) {
    yield docConflictPath(path, attempt, extension);
  }
}

function removalNote(doc: SyncDoc): string {
  return [
    `# ${doc.path} was removed in EQNX Cloud`,
    "",
    `${doc.changedBy.label} removed it on ${doc.updatedAt}, after it had been edited on this machine.`,
    "The edited copy is still here, and is not syncing.",
    "",
    "- To keep it, delete this file. The doc is then saved to EQNX Cloud again.",
    "- To remove it here too, delete the doc and this file.",
    "",
  ].join("\n");
}
