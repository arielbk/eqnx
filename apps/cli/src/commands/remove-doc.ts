import {
  DOC_POINTER_SUFFIX,
  isInternalDocPath,
  moveFileAcrossDevices,
  resolveTaskDocsDir,
  STATE_DOCUMENT_FILENAME,
  type TaskDoc,
} from "@trace/core";
import { existsSync, lstatSync, mkdirSync, realpathSync } from "node:fs";
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { parseRemoveDocArgs, removeDocUsage } from "./parsers.ts";
import {
  attempt,
  failure,
  isHelpFlag,
  success,
  withStore,
  type CommandResult,
} from "./seam.ts";
import { renderTaskDocManifest } from "./state-footer.ts";
import { requestAutomaticSync } from "./sync.ts";
import type { CommandContext } from "./task-operations.ts";

export function taskRemoveDocOperation(
  rawArgs: string[],
  ctx: CommandContext,
): CommandResult {
  if (rawArgs.some(isHelpFlag)) return success(`${removeDocUsage()}\n`);
  const parsedAttempt = attempt(() => parseRemoveDocArgs(rawArgs));
  if (!parsedAttempt.ok) return parsedAttempt.result;
  const { ref, path, deleteFile } = parsedAttempt.value;

  const result = withStore(ctx.env, (store, databasePath) => {
    const task = store.getTaskByRef(ref);
    if (!task) return failure(`Task not found: ${ref}`, 1);
    const docsDir = resolveTaskDocsDir(databasePath, task.slug);
    const docs = store.listDocsForTask(task.id);

    const target = findTarget(docs, docsDir, ctx.cwd, path);
    if (!target) return failure(`Not a doc of ${task.slug}: ${path}`, 1);
    if (target.path === join(docsDir, STATE_DOCUMENT_FILENAME)) {
      return failure(
        "EQNX manages the task's state.md, so it cannot be removed.",
        1,
      );
    }

    const fileThere = existsSync(target.path);
    // What has to leave the docs folder for the doc to stay off the list. Sync
    // reads a file missing from there as a removal, so this is also what takes
    // the doc off other machines.
    let discard: string | undefined;
    if (target.inside) {
      if (!deleteFile) {
        return failure(
          `${target.path} is in the task's docs folder, where every file is listed. Pass --delete-file to move it to the EQNX trash.`,
          1,
        );
      }
      const conflict = store
        .listDocConflicts(task.id)
        .find((entry) => entry.path === target.path.normalize("NFC"));
      if (conflict) {
        return failure(
          `${target.path} also changed in the cloud. Settle that first: combine it with ${conflict.conflictPath}, then delete that file.`,
          1,
        );
      }
      discard = target.path;
    } else {
      if (deleteFile && fileThere) {
        return failure(
          `${target.path} is outside the task's docs folder, so EQNX will not delete it. Run this without --delete-file to take it off the task.`,
          1,
        );
      }
      discard = target.doc?.promoted?.pointerPath;
    }

    let trashed: string | undefined;
    if (discard !== undefined) {
      const source = discard;
      const moved = attempt(
        () => moveToTrash(source, databasePath, task.slug),
        1,
      );
      if (!moved.ok) return moved.result;
      trashed = moved.value;
    }
    for (const row of target.rows) store.removeTaskDoc(task.id, row);
    renderTaskDocManifest(store, databasePath, task);

    const removed = `Removed ${target.path} from ${task.slug}.`;
    if (target.inside)
      return success(`${removed} The file is now at ${trashed}\n`);
    return success(
      fileThere
        ? `${removed} The file is still there.\n`
        : `${removed} There was no file at that path.\n`,
    );
  });
  if (result.exitCode === 0) (ctx.triggerSync ?? requestAutomaticSync)(ctx.env);
  return result;
}

type Target = {
  path: string;
  /** Whether it is a file in the task's docs folder, which lists itself. */
  inside: boolean;
  doc?: TaskDoc;
  /** Every path the doc may be registered under. */
  rows: Set<string>;
};

/** The doc `path` names: from the current folder, then from the docs folder,
 * then exactly as an older version may have recorded it. */
function findTarget(
  docs: TaskDoc[],
  docsDir: string,
  cwd: string,
  path: string,
): Target | null {
  const candidates = new Set([
    resolve(cwd, path),
    resolve(docsDir, path),
    path,
  ]);
  for (const candidate of candidates) {
    const doc = docs.find(
      (entry) =>
        entry.path === candidate ||
        entry.promoted?.pointerPath === candidate ||
        entry.promoted?.pointerPath === `${candidate}${DOC_POINTER_SUFFIX}`,
    );
    if (doc?.promoted) {
      const { pointerPath } = doc.promoted;
      return {
        path: doc.path,
        inside: false,
        doc,
        rows: new Set([doc.path, pointerPath, relative(docsDir, pointerPath)]),
      };
    }
    const inFolder = isAbsolute(candidate)
      ? fileInFolder(docsDir, candidate)
      : null;
    if (inFolder && !isInternalDocPath(inFolder)) {
      const aliases = docs
        .map((entry) => entry.path)
        .filter((entry) => fileInFolder(docsDir, entry) === inFolder);
      return {
        path: inFolder,
        inside: true,
        rows: new Set([inFolder, relative(docsDir, inFolder), ...aliases]),
      };
    }
    if (doc || candidate === join(docsDir, STATE_DOCUMENT_FILENAME)) {
      return {
        path: candidate,
        inside: false,
        doc,
        rows: new Set([candidate]),
      };
    }
  }
  return null;
}

/** Where `path` really is in the docs folder, or null when it is not a file
 * there. Links are resolved both ways: one may lead in or out. */
function fileInFolder(docsDir: string, path: string): string | null {
  try {
    if (!isAbsolute(path) || !lstatSync(path).isFile()) return null;
    const inside = relative(
      realpathSync.native(docsDir),
      realpathSync.native(path),
    );
    return inside === ".." ||
      inside.startsWith(`..${sep}`) ||
      isAbsolute(inside)
      ? null
      : join(docsDir, inside);
  } catch {
    return null;
  }
}

/** Move a file to `trash/<task>` beside the EQNX database, under the first
 * free name. Returns where it went. */
function moveToTrash(
  source: string,
  databasePath: string,
  slug: string,
): string {
  const folder = join(dirname(resolve(databasePath)), "trash", slug);
  mkdirSync(folder, { recursive: true });
  const extension = extname(source);
  const stem = basename(source, extension);
  let target = join(folder, basename(source));
  for (
    let attempt = 2;
    lstatSync(target, { throwIfNoEntry: false });
    attempt += 1
  ) {
    target = join(folder, `${stem}-${attempt}${extension}`);
  }
  moveFileAcrossDevices(source, target);
  return target;
}
