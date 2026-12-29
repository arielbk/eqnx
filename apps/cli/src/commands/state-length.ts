import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/**
 * The most words the "Current state" section of a state.md may hold before
 * `eqnx state check` asks for a rewrite. The section is meant to be one
 * paragraph; this leaves room for a long one. The `eqnx-state` skill quotes
 * the same number.
 */
export const CURRENT_STATE_WORD_LIMIT = 200;

/** Words in a piece of markdown, leaving out bare markers such as `-` or `—`. */
export function countWords(text: string): number {
  return text.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token))
    .length;
}

/**
 * Remember that a task was asked to shorten this exact text, and report
 * whether the request is new. Each text is asked about once, so an agent that
 * leaves it alone is not blocked again on every turn. Line endings and spacing
 * do not make a text new.
 *
 * Kept beside the database as `state-length.json`, one hash per task, because
 * every hook run is its own process. When it cannot be written the answer is
 * false: Copilot's stop hook has no other guard against asking forever.
 */
export function claimLengthReminder(
  databasePath: string,
  taskId: string,
  text: string,
): boolean {
  const path = join(dirname(resolve(databasePath)), "state-length.json");
  const hash = createHash("sha256")
    .update(text.trim().replace(/\s+/g, " "))
    .digest("hex");
  const reminded = readReminders(path);
  if (reminded[taskId] === hash) return false;
  try {
    mkdirSync(dirname(path), { recursive: true });
    const temporaryPath = `${path}.${process.pid}.tmp`;
    writeFileSync(
      temporaryPath,
      JSON.stringify({ ...reminded, [taskId]: hash }),
    );
    renameSync(temporaryPath, path);
    return true;
  } catch {
    return false;
  }
}

function readReminders(path: string): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}
