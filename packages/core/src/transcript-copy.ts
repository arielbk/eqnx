import {
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { resolveKeepConversations } from "./config.ts";
import { getTranscriptAdapter } from "./transcript-adapter.ts";
import { normalizeLimit, type TranscriptMessage } from "./transcript-messages.ts";
import { hasReadableTranscript } from "./transcript-tail.ts";
import type { SessionTool } from "./types.ts";

// A Session row points at a transcript the agent owns, and agents clean up
// after themselves: Claude Code deletes transcripts after 30 days by default.
// EQNX keeps its own copy of a bound session's conversation so re-entry still
// has something to read. The copy is the user and assistant text only — no tool
// calls, tool output or images — which keeps it small and is exactly what
// `eqnx session tail` prints. It is machine-local and never synced.

export type TranscriptRef = {
  id: string;
  tool: SessionTool;
  transcriptPath: string;
};

/** The folder holding every copy: `transcripts/` by the database. */
export function transcriptCopiesDir(databasePath: string): string {
  return join(dirname(resolve(databasePath)), "transcripts");
}

/** Where EQNX keeps its copy: `transcripts/<tool>/<id>.jsonl` by the database. */
export function transcriptCopyPath(
  databasePath: string,
  session: Pick<TranscriptRef, "id" | "tool">,
): string {
  return join(
    transcriptCopiesDir(databasePath),
    session.tool,
    `${encodeURIComponent(session.id)}.jsonl`,
  );
}

/**
 * Bring EQNX's copy of one session up to date. The copy carries the original's
 * mtime, so an unchanged transcript costs two stats. Returns whether it had to
 * read the original.
 */
export function keepTranscriptCopy(
  databasePath: string,
  session: TranscriptRef,
): boolean {
  const original = statOrNull(session.transcriptPath);
  if (!original?.isFile()) return false;

  const copyPath = transcriptCopyPath(databasePath, session);
  const copy = statOrNull(copyPath);
  // To the millisecond, because an agent can write its last reply moments after
  // a copy; the slack covers rounding when the mtime is stamped below. A
  // filesystem with coarser times only costs a repeat read.
  if (copy && Math.abs(copy.mtimeMs - original.mtimeMs) < 2) return false;

  const messages = getTranscriptAdapter(session.tool).readTail({
    transcriptPath: session.transcriptPath,
    limit: Number.MAX_SAFE_INTEGER,
  });
  // An empty read is a session with no text, or a transcript caught mid-write.
  // Never let it replace a good copy; the mtime below still records the visit,
  // so an unreadable file is not re-read until it changes.
  if (messages.length > 0 || !copy) {
    mkdirSync(dirname(copyPath), { recursive: true, mode: 0o700 });
    const temporaryPath = `${copyPath}.${process.pid}.tmp`;
    writeFileSync(
      temporaryPath,
      messages.map((message) => `${JSON.stringify(message)}\n`).join(""),
      { mode: 0o600 },
    );
    renameSync(temporaryPath, copyPath);
  }
  utimesSync(copyPath, original.atime, original.mtime);
  return true;
}

/**
 * Catch up on many sessions, stopping once `budgetMs` is spent. Callers run
 * this inside agent hooks, so a large backlog is worked off over several calls
 * rather than holding up one session start. One bad transcript never stops the
 * rest. Does nothing when the user has turned `keep-conversations` off.
 */
export function keepTranscriptCopies(
  databasePath: string,
  sessions: readonly TranscriptRef[],
  budgetMs: number,
): void {
  if (!resolveKeepConversations(databasePath)) return;
  const deadline = Date.now() + budgetMs;
  for (const session of sessions) {
    if (Date.now() >= deadline) return;
    try {
      keepTranscriptCopy(databasePath, session);
    } catch {
      continue;
    }
  }
}

/** Whether EQNX's copy of this session has any conversation in it. */
export function hasTranscriptCopy(
  databasePath: string,
  session: Pick<TranscriptRef, "id" | "tool">,
): boolean {
  return (statOrNull(transcriptCopyPath(databasePath, session))?.size ?? 0) > 0;
}

/**
 * The last messages of a session, from the agent's own transcript when it is
 * still there and from EQNX's copy when it is not. `null` means neither exists
 * on this machine, which is different from a session that said nothing.
 */
export function readSessionTail(
  databasePath: string,
  session: TranscriptRef,
  limit?: number,
): TranscriptMessage[] | null {
  if (hasReadableTranscript(session)) {
    return getTranscriptAdapter(session.tool).readTail({
      transcriptPath: session.transcriptPath,
      limit,
    });
  }
  if (!hasTranscriptCopy(databasePath, session)) return null;
  return readFileSync(transcriptCopyPath(databasePath, session), "utf8")
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as TranscriptMessage)
    .slice(-normalizeLimit(limit));
}

function statOrNull(path: string) {
  try {
    return statSync(path);
  } catch {
    return null;
  }
}
