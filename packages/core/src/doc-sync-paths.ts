/**
 * What a synced doc's path may look like, and which files in a docs folder are
 * EQNX's own rather than the user's. Pure string rules: whether a path really
 * stays inside the folder on this disk (symlinks) is checked where it is
 * written.
 */

/** The largest doc the sync service takes, after decoding. */
export const SYNC_DOC_MAX_BYTES = 1024 * 1024;
/** The largest request the sync service takes. */
export const SYNC_REQUEST_MAX_BYTES = 8 * 1024 * 1024;

const MAX_PATH_BYTES = 512;

/** Why `path` cannot name a synced doc, or null when it can. */
export function syncDocPathProblem(path: unknown): string | null {
  if (typeof path !== "string" || path.length === 0) return "it is empty";
  if (new TextEncoder().encode(path).length > MAX_PATH_BYTES) {
    return `it is longer than ${MAX_PATH_BYTES} bytes`;
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f]/.test(path)) {
    return "it contains a control character";
  }
  if (path.includes("\\")) return "it contains a backslash";
  if (/^[a-z]:/i.test(path)) return "it names a drive";
  if (path !== path.normalize("NFC")) return "it is not NFC-normalised";
  if (
    path
      .split("/")
      .some((segment) => segment === "" || segment === "." || segment === "..")
  ) {
    return "it is not a plain path inside the docs folder";
  }
  return null;
}

const CONFLICT_MARK = ".eqnx-cloud-conflict";
const CONFLICT_NAME = /\.eqnx-cloud-conflict(?:-\d+)?(?:\.[^./]+)?$/i;
const TEMPORARY_NAME = /^\.eqnx-sync-.*\.tmp$/i;
const SYSTEM_NAME = /^(?:\.DS_Store|Thumbs\.db|desktop\.ini)$/i;

/** Prefix of the temporary files a pull writes before renaming into place. */
export const SYNC_TEMPORARY_PREFIX = ".eqnx-sync-";

function baseName(path: string): string {
  return path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
}

/** True for the cloud's copy of a doc, saved beside the local one. */
export function isDocConflictPath(path: string): boolean {
  return CONFLICT_NAME.test(baseName(path));
}

/** True for files in a docs folder that are never docs: never listed or synced. */
export function isInternalDocPath(path: string): boolean {
  const name = baseName(path);
  return CONFLICT_NAME.test(name) || TEMPORARY_NAME.test(name);
}

/** True for files an operating system leaves behind; listed, but never sent. */
export function isSystemDocPath(path: string): boolean {
  return SYSTEM_NAME.test(baseName(path));
}

/**
 * Where the cloud's version of `path` is saved. `attempt` numbers the name
 * from 2 when an earlier one is taken. `extension` replaces the doc's own, for
 * a note about the doc rather than a copy of it.
 */
export function docConflictPath(
  path: string,
  attempt = 1,
  extension?: string,
): string {
  const name = baseName(path);
  const folder = path.slice(0, path.length - name.length);
  const dot = name.lastIndexOf(".");
  // Trimmed so a long name plus the mark still fits a 255-byte file name.
  const stem = trimToBytes(dot > 0 ? name.slice(0, dot) : name, 180);
  const suffix = extension ?? (dot > 0 ? name.slice(dot) : "");
  return `${folder}${stem}${CONFLICT_MARK}${attempt > 1 ? `-${attempt}` : ""}${suffix}`;
}

function trimToBytes(value: string, limit: number): string {
  let trimmed = value;
  while (new TextEncoder().encode(trimmed).length > limit) {
    trimmed = [...trimmed].slice(0, -1).join("");
  }
  return trimmed;
}

const MEDIA_TYPES: Record<string, string> = {
  md: "text/markdown",
  markdown: "text/markdown",
  mdx: "text/markdown",
  txt: "text/plain",
  log: "text/plain",
  csv: "text/csv",
  html: "text/html",
  htm: "text/html",
  css: "text/css",
  js: "text/javascript",
  json: "application/json",
  yaml: "application/yaml",
  yml: "application/yaml",
  xml: "application/xml",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  pdf: "application/pdf",
};

export function syncDocMediaType(path: string, isText: boolean): string {
  const extension = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? "";
  return (
    MEDIA_TYPES[extension] ??
    (isText ? "text/plain" : "application/octet-stream")
  );
}
