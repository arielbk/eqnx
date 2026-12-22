import { readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, extname, relative, resolve, sep } from "node:path";
import { buildTaskExportZip } from "./export-input.ts";
import { renderMarkdown, toggleTaskListCheckbox } from "./markdown.ts";
import { openTraceStore, resolveTaskDocsDir } from "./store.ts";
import { readSyncStatus } from "./sync-status.ts";
import { traceConnection, type TraceClientScope } from "./connection.ts";
import {
  partitionStateDocument,
  reconcileStateDocumentManifest,
} from "./state-document.ts";
import { resolveDocTitle } from "./display-title.ts";
import type { TaskDoc } from "./types.ts";

export type TraceApiResponse = {
  status: number;
  /** JSON/text for most routes; raw bytes for binary downloads such as zip export. */
  body: string | Uint8Array;
  contentType?: string;
  contentDisposition?: string;
};

/**
 * A minimal structural view of a node `http.ServerResponse` (also satisfied by
 * Connect/Vite's response object). Lets `writeTraceApiResponse` apply a
 * framework-agnostic {@link TraceApiResponse} without `@trace/core` importing
 * `node:http`.
 */
export interface TraceApiResponseSink {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(chunk?: string | Uint8Array): void;
}

const JSON_CONTENT_TYPE = "application/json";

/**
 * Host-provided context the router cannot derive from the database: whether the
 * serving process has a sync server configured (`resolveConfiguredServerUrl`).
 * The env stays at the host boundary, matching how `resolveDatabasePath(env)`
 * is resolved by the caller.
 */
export interface TraceApiRequestOptions {
  syncServerConfigured?: boolean;
  /** Credential presence is read by the host; cached sync status is not proof of sign-in. */
  accountCredentialsPresent?: boolean;
  /** The version of the EQNX runtime serving this request, reported by the
   * connection handshake. The host resolves it, since only it knows whether it
   * is a packaged CLI, a dev server, or a pinned test double. */
  runtimeVersion?: string;
  /** The authority this request arrived with, which decides the capabilities
   * the handshake advertises. Absent means the bundled same-origin board. */
  clientScope?: TraceClientScope;
  /** The effective `auto-sync` policy for the serving process
   * (`resolveAutoSyncEnabled`), reported with the sync status so the board can
   * show the mode without reading `config.json` itself. Resolved per request,
   * since the user may flip the setting while the board is open. Absent means
   * the effective default, on. */
  autoSyncEnabled?: boolean;
  /** Called after any successful synced mutation (archive/unarchive, pin/unpin,
   * checkbox toggle) so the host can schedule a background sync that pushes the
   * change promptly instead of waiting for the next unrelated sync. */
  onMutation?: () => void;
  /** Host hook behind `POST /api/sync`: run a background sync now (the board
   * client asks on window focus). Absent when the host has no sync trigger
   * (e.g. the Vite dev middleware). */
  requestSync?: () => void;
}

/**
 * Framework-agnostic router for the trace web API. Returns a response for any
 * `/api/...` request, or `null` when the request is not an API request — so an
 * HTTP host can fall through to static assets / SPA handling. Shared by the Vite
 * dev middleware and the standalone `eqnx serve` server so the two never fork.
 */
export function handleTraceApiRequest(
  databasePath: string,
  method: string,
  rawUrl: string,
  body?: string,
  options?: TraceApiRequestOptions,
): TraceApiResponse | null {
  const path = rawUrl.split("?", 1)[0] ?? rawUrl;

  if (path === "/api/connection" || path === "/api/connection/") {
    if (method !== "GET") return methodNotAllowed();
    return json(
      traceConnection({
        runtimeVersion: options?.runtimeVersion,
        scope: options?.clientScope,
      }),
    );
  }

  if (path === "/api/config") {
    if (method !== "GET") return methodNotAllowed();
    return json({ home: homedir() });
  }

  if (path === "/api/sync/status") {
    if (method !== "GET") return methodNotAllowed();
    const status = options?.accountCredentialsPresent === false
      ? { state: "logged-out" as const }
      : readSyncStatus(databasePath);
    return json({
      ...status,
      ...(status.state === "logged-out"
        ? { serverConfigured: options?.syncServerConfigured ?? false }
        : {}),
      autoSync: options?.autoSyncEnabled ?? true,
    });
  }

  if (path === "/api/sync" || path === "/api/sync/") {
    if (method !== "POST") return methodNotAllowed();
    options?.requestSync?.();
    return json({ requested: Boolean(options?.requestSync) });
  }

  if (path !== "/api/tasks" && !path.startsWith("/api/tasks/")) {
    return path.startsWith("/api/") ? notFound() : null;
  }

  try {
    if (path === "/api/tasks" || path === "/api/tasks/") {
      if (method !== "GET") return methodNotAllowed();
      const store = openTraceStore(databasePath);
      try {
        // Keep the bulk preview of state prose on the local board.
        return json(
          store.listTaskSummaries({
            includeNextStep: options?.clientScope !== "hosted",
          }),
        );
      } finally {
        store.close();
      }
    }

    const archiveMatch = /^\/api\/tasks\/([^/]+)\/(archive|unarchive)\/?$/.exec(
      path,
    );
    if (archiveMatch?.[1] && archiveMatch[2]) {
      if (method !== "POST") return methodNotAllowed();
      const store = openTraceStore(databasePath);
      try {
        const ref = decodeURIComponent(archiveMatch[1]);
        const task =
          archiveMatch[2] === "archive"
            ? store.archiveTask(ref)
            : store.unarchiveTask(ref);
        options?.onMutation?.();
        return json(task);
      } finally {
        store.close();
      }
    }

    // Declining the board's "looks done — archive?" offer. It never archives,
    // and it is machine-local (not synced), so no sync is scheduled for it.
    const dismissMatch =
      /^\/api\/tasks\/([^/]+)\/dismiss-archive-suggestion\/?$/.exec(path);
    if (dismissMatch?.[1]) {
      if (method !== "POST") return methodNotAllowed();
      const store = openTraceStore(databasePath);
      try {
        return json(
          store.dismissArchiveSuggestion(decodeURIComponent(dismissMatch[1])),
        );
      } finally {
        store.close();
      }
    }

    const pinMatch = /^\/api\/tasks\/([^/]+)\/(pin|unpin)\/?$/.exec(path);
    if (pinMatch?.[1] && pinMatch[2]) {
      if (method !== "POST") return methodNotAllowed();
      const store = openTraceStore(databasePath);
      try {
        const ref = decodeURIComponent(pinMatch[1]);
        const task =
          pinMatch[2] === "pin" ? store.pinTask(ref) : store.unpinTask(ref);
        options?.onMutation?.();
        return json(task);
      } finally {
        store.close();
      }
    }

    const exportMatch = /^\/api\/tasks\/([^/]+)\/export\/?$/.exec(path);
    if (exportMatch?.[1]) {
      if (method !== "GET") return methodNotAllowed();
      const store = openTraceStore(databasePath);
      try {
        const exported = buildTaskExportZip(
          store,
          databasePath,
          decodeURIComponent(exportMatch[1]),
          { includeTranscripts: transcriptsQueryEnabled(rawUrl) },
        );
        if (!exported) return notFound();
        return {
          status: 200,
          body: exported.bytes,
          contentType: "application/zip",
          contentDisposition: `attachment; filename="${exported.fileName}"`,
        };
      } finally {
        store.close();
      }
    }

    const match = /^\/api\/tasks\/([^/]+)\/timeline\/?$/.exec(path);
    if (match?.[1]) {
      if (method !== "GET") return methodNotAllowed();
      const store = openTraceStore(databasePath);
      try {
        const timeline = store.getTaskTimeline(decodeURIComponent(match[1]));
        return timeline ? json(timeline) : notFound();
      } finally {
        store.close();
      }
    }

    const moveMatch = /^\/api\/tasks\/([^/]+)\/docs\/move\/?$/.exec(path);
    if (moveMatch?.[1]) {
      if (method !== "POST") return methodNotAllowed();
      let input: Record<string, unknown>;
      try {
        input = JSON.parse(body ?? "") as Record<string, unknown>;
      } catch {
        return badRequest("Invalid JSON body");
      }
      if (
        !input ||
        typeof input.path !== "string" ||
        !input.path.trim() ||
        (input.to !== "repo" && input.to !== "task") ||
        (input.repoPath !== undefined && typeof input.repoPath !== "string")
      ) {
        return badRequest(
          "path and to (repo or task) are required; repoPath must be a string",
        );
      }
      const store = openTraceStore(databasePath);
      try {
        const task = store.getTaskByRef(decodeURIComponent(moveMatch[1]));
        if (!task) return notFound();
        let doc: TaskDoc;
        try {
          doc = store.moveTaskDoc(task.id, input.path, {
            to: input.to,
            ...(typeof input.repoPath === "string"
              ? { repoPath: input.repoPath }
              : {}),
          });
        } catch (error) {
          return {
            status: 409,
            body: error instanceof Error ? error.message : String(error),
          };
        }
        const docsDir = resolveTaskDocsDir(databasePath, task.slug);
        reconcileStateDocumentManifest(
          docsDir,
          task.title,
          partitionStateDocument(store.listDocsForTask(task.id)).others.map(
            (item) => {
              let content: string | null = null;
              try {
                content = readFileSync(item.path, "utf8");
              } catch {
                /* Unavailable repository file. */
              }
              return {
                label: resolveDocTitle(item, content),
                href: relative(docsDir, item.path) || basename(item.path),
                ...(item.description ? { description: item.description } : {}),
              };
            },
          ),
        );
        options?.onMutation?.();
        return json(doc);
      } finally {
        store.close();
      }
    }

    const checkboxMatch = /^\/api\/tasks\/([^/]+)\/docs\/checkbox\/?$/.exec(
      path,
    );
    if (checkboxMatch?.[1]) {
      if (method !== "POST") return methodNotAllowed();
      const store = openTraceStore(databasePath);
      try {
        const task = store.getTaskByRef(decodeURIComponent(checkboxMatch[1]));
        if (!task) return notFound();
        const response = toggleTaskDocCheckbox(
          databasePath,
          task.slug,
          promotedDocPaths(store, task.id),
          otherCheckoutDocPaths(store, task.id),
          body,
        );
        if (response.status === 200) options?.onMutation?.();
        return response;
      } finally {
        store.close();
      }
    }

    const docsMatch = /^\/api\/tasks\/([^/]+)\/docs\/?$/.exec(path);
    if (docsMatch?.[1]) {
      if (method !== "GET") return methodNotAllowed();
      const store = openTraceStore(databasePath);
      try {
        const task = store.getTaskByRef(decodeURIComponent(docsMatch[1]));
        if (!task) return notFound();

        const docPath = new URLSearchParams(rawUrl.split("?", 2)[1] ?? "").get(
          "path",
        );
        if (!docPath) return badRequest("path query parameter is required");

        return readTaskDocContents(
          databasePath,
          task.slug,
          promotedDocPaths(store, task.id),
          docPath,
        );
      } finally {
        store.close();
      }
    }

    return notFound();
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Task not found:")) {
      return { status: 404, body: error.message };
    }
    return {
      status: 500,
      body: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Apply a {@link TraceApiResponse} to a node/Connect-style response object. */
export function writeTraceApiResponse(
  sink: TraceApiResponseSink,
  response: TraceApiResponse,
): void {
  sink.statusCode = response.status;
  if (response.contentType) {
    sink.setHeader("content-type", response.contentType);
  }
  if (response.contentDisposition) {
    sink.setHeader("content-disposition", response.contentDisposition);
  }
  sink.end(response.body);
}

function json(payload: unknown): TraceApiResponse {
  return {
    status: 200,
    body: JSON.stringify(payload),
    contentType: JSON_CONTENT_TYPE,
  };
}

function notFound(): TraceApiResponse {
  return { status: 404, body: "" };
}

function methodNotAllowed(): TraceApiResponse {
  return { status: 405, body: "" };
}

function badRequest(message: string): TraceApiResponse {
  return { status: 400, body: message };
}

function transcriptsQueryEnabled(rawUrl: string): boolean {
  const value = new URLSearchParams(rawUrl.split("?", 2)[1] ?? "").get(
    "transcripts",
  );
  if (value === null) return false;
  return value === "1" || value.toLowerCase() === "true";
}

/** Content types for non-markdown docs, served as raw text. */
const DOC_TEXT_CONTENT_TYPES: Record<string, string> = {
  ".json": "application/json",
  ".yaml": "text/plain",
  ".yml": "text/plain",
  ".txt": "text/plain",
};

/**
 * Read a task doc for the read-only doc viewer. `docPath` is resolved against
 * the task's docs directory (absolute paths are accepted too) and rejected if
 * it escapes that directory — this is the only guard against path traversal
 * and against docs registered with an out-of-bounds path. `.md` docs are
 * rendered to sanitized HTML; everything else is returned as raw text with a
 * best-effort content type.
 */
function readTaskDocContents(
  databasePath: string,
  taskSlug: string,
  promotedPaths: ReadonlySet<string>,
  docPath: string,
): TraceApiResponse {
  const resolved = resolveInBoundsDocPath(
    databasePath,
    taskSlug,
    promotedPaths,
    docPath,
  );
  if (!resolved) {
    return badRequest("Doc path is outside the task's docs directory");
  }

  let isFile: boolean;
  try {
    isFile = statSync(resolved).isFile();
  } catch {
    return notFound();
  }

  if (!isFile) {
    return { status: 500, body: "Doc could not be read" };
  }

  let content: string;
  try {
    content = readFileSync(resolved, "utf8");
  } catch {
    return { status: 500, body: "Doc could not be read" };
  }

  const extension = extname(resolved).toLowerCase();
  if (extension === ".md") {
    return {
      status: 200,
      body: renderMarkdown(content),
      contentType: "text/html",
    };
  }

  return {
    status: 200,
    body: content,
    contentType: DOC_TEXT_CONTENT_TYPES[extension] ?? "text/plain",
  };
}

/**
 * Resolve `docPath` against the task's docs directory, returning the absolute
 * path or `null` if it escapes that directory. The single guard against path
 * traversal (and against out-of-bounds registered doc paths) shared by the
 * read-only viewer and the checkbox writer. The one exception is a promoted
 * doc's repo file, which the task's own pointer vouches for: it is allowed by
 * exact match against the paths the task's pointers resolve to, never by
 * prefix, so a pointer cannot open the rest of the repo.
 */
function resolveInBoundsDocPath(
  databasePath: string,
  taskSlug: string,
  promotedPaths: ReadonlySet<string>,
  docPath: string,
): string | null {
  const docsDir = resolveTaskDocsDir(databasePath, taskSlug);
  const resolved = resolve(docsDir, docPath);
  if (promotedPaths.has(resolved)) return resolved;
  return resolved.startsWith(docsDir + sep) ? resolved : null;
}

// Promoted docs this machine found only in another checkout of the project.
// They read fine, but may be another branch's version: never written to.
function otherCheckoutDocPaths(
  store: { listDocsForTask(taskId: string): TaskDoc[] },
  taskId: string,
): Set<string> {
  return new Set(
    store
      .listDocsForTask(taskId)
      .flatMap((doc) => (doc.promoted?.otherCheckout ? [doc.path] : [])),
  );
}

function promotedDocPaths(
  store: { listDocsForTask(taskId: string): TaskDoc[] },
  taskId: string,
): Set<string> {
  return new Set(
    store
      .listDocsForTask(taskId)
      .flatMap((doc) => (doc.promoted ? [doc.path] : [])),
  );
}

/**
 * Apply a checkbox toggle to a task doc: read the in-bounds `.md`, flip the Nth
 * task-list marker via {@link toggleTaskListCheckbox}, and write it back. An
 * out-of-range index is a safe no-op (the unchanged content is written). The
 * body must be JSON `{ path: string, index: integer, checked: boolean }`.
 */
function toggleTaskDocCheckbox(
  databasePath: string,
  taskSlug: string,
  promotedPaths: ReadonlySet<string>,
  otherCheckoutPaths: ReadonlySet<string>,
  body: string | undefined,
): TraceApiResponse {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body ?? "");
  } catch {
    return badRequest("Request body must be JSON");
  }

  if (typeof parsed !== "object" || parsed === null) {
    return badRequest("Body requires { path, index, checked }");
  }
  const { path: docPath, index, checked } = parsed as Record<string, unknown>;
  if (
    typeof docPath !== "string" ||
    !Number.isInteger(index) ||
    typeof checked !== "boolean"
  ) {
    return badRequest("Body requires { path, index, checked }");
  }

  const resolved = resolveInBoundsDocPath(
    databasePath,
    taskSlug,
    promotedPaths,
    docPath,
  );
  if (!resolved) {
    return badRequest("Doc path is outside the task's docs directory");
  }
  if (otherCheckoutPaths.has(resolved)) {
    return {
      status: 409,
      body: "This doc was read from another checkout of the project; edit it there",
    };
  }

  let content: string;
  try {
    content = readFileSync(resolved, "utf8");
  } catch {
    return notFound();
  }

  const updated = toggleTaskListCheckbox(content, index as number, checked);
  try {
    writeFileSync(resolved, updated);
  } catch {
    return { status: 500, body: "Doc could not be written" };
  }

  return json({ ok: true });
}
