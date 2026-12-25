import {
  partitionStateDocument,
  reconcileStateDocumentManifest,
  resolveDocTitle,
  resolveTaskDocsDir,
  type ManifestEntry,
  type Task,
} from "@trace/core";
import { readFileSync } from "node:fs";
import { basename, relative } from "node:path";
import type { Store } from "./seam.ts";

// Read a doc's body for title resolution, returning null when it can't be read
// (missing file, external/symlinked path, permissions). A null body simply
// lets resolveDocTitle fall through to the filename.
function readDocContent(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

// Re-render the task's machine-owned State Document manifest footer from the
// docs currently registered for the task. The prose and its stamp are left
// untouched; the file is created from a scaffold when absent.
export function renderTaskDocManifest(
  store: Store,
  databasePath: string,
  task: Task,
): void {
  reconcileStateDocumentManifest(
    resolveTaskDocsDir(databasePath, task.slug),
    task.title,
    buildManifestEntries(store, databasePath, task),
  );
}

// Reconcile the task's state.md footer, but only once the task has at least one
// non-state doc — an empty task should not sprout a bare manifest (mirroring the
// guard in `eqnx state check`). Idempotent (write-if-changed in
// the State Document module), so calling it on every bind is a safe no-op when the
// footer is already current.
export function reconcileStateFooter(
  store: Store,
  databasePath: string,
  task: Task,
): void {
  const { others } = partitionStateDocument(store.listDocsForTask(task.id));
  if (others.length > 0) {
    renderTaskDocManifest(store, databasePath, task);
  }
}

// Build the rendered manifest rows for a task's currently-registered non-state
// docs, resolving each display title through the shared fallback chain (explicit
// title → first H1 → filename) and reading the file body so the H1 branch can
// fire. The State Document is excluded from its own manifest.
export function buildManifestEntries(
  store: Store,
  databasePath: string,
  task: Task,
): ManifestEntry[] {
  const docsDir = resolveTaskDocsDir(databasePath, task.slug);
  return partitionStateDocument(store.listDocsForTask(task.id))
    .others.map((doc) => ({
      label: resolveDocTitle(doc, readDocContent(doc.path)),
      href: relative(docsDir, doc.path) || basename(doc.path),
      ...(doc.description ? { description: doc.description } : {}),
    }));
}
