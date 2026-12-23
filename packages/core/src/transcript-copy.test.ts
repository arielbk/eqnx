import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { resolveConfigPath, updateConfigFile } from "./config.ts";
import {
  hasTranscriptCopy,
  keepTranscriptCopies,
  keepTranscriptCopy,
  readSessionTail,
  transcriptCopyPath,
} from "./transcript-copy.ts";

let dir: string;
let databasePath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "trace-copy-"));
  databasePath = join(dir, "store", "trace.sqlite");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function line(role: "user" | "assistant", content: unknown): string {
  return `${JSON.stringify({ type: role, message: { role, content } })}\n`;
}

function session(id: string, transcript: string) {
  const transcriptPath = join(dir, `${encodeURIComponent(id)}.jsonl`);
  writeFileSync(transcriptPath, transcript);
  return { id, tool: "claude" as const, transcriptPath };
}

test("the conversation outlives the agent's transcript, without tool traffic", () => {
  const ref = session(
    "s1",
    line("user", "Fix checkout") +
      line("assistant", [
        { type: "text", text: "On it" },
        { type: "tool_use", name: "Bash", input: { command: "SECRET-INPUT" } },
      ]) +
      line("user", [{ type: "tool_result", content: "SECRET-OUTPUT" }]),
  );
  expect(keepTranscriptCopy(databasePath, ref)).toBe(true);
  rmSync(ref.transcriptPath);

  expect(readSessionTail(databasePath, ref)).toEqual([
    { role: "user", text: "Fix checkout" },
    { role: "assistant", text: "On it" },
  ]);
  expect(readSessionTail(databasePath, ref, 1)).toHaveLength(1);
  const copy = transcriptCopyPath(databasePath, ref);
  expect(readFileSync(copy, "utf8")).not.toContain("SECRET");
  if (process.platform !== "win32") {
    expect(statSync(copy).mode & 0o777).toBe(0o600);
  }
});

test("an unchanged transcript is not read again, a changed one is", () => {
  const ref = session("s1", line("user", "one"));
  expect(keepTranscriptCopy(databasePath, ref)).toBe(true);
  expect(keepTranscriptCopy(databasePath, ref)).toBe(false);

  writeFileSync(ref.transcriptPath, line("user", "one") + line("user", "two"));
  const later = new Date(Date.now() + 5000);
  utimesSync(ref.transcriptPath, later, later);
  expect(keepTranscriptCopy(databasePath, ref)).toBe(true);
  rmSync(ref.transcriptPath);
  expect(readSessionTail(databasePath, ref)).toHaveLength(2);
});

test("a reply written in the same second as the copy is still picked up", () => {
  const ref = session("s1", line("user", "question"));
  const second = Math.floor(Date.now() / 1000);
  utimesSync(ref.transcriptPath, second + 0.2, second + 0.2);
  keepTranscriptCopy(databasePath, ref);

  writeFileSync(
    ref.transcriptPath,
    line("user", "question") + line("assistant", "the final answer"),
  );
  utimesSync(ref.transcriptPath, second + 0.7, second + 0.7);
  expect(keepTranscriptCopy(databasePath, ref)).toBe(true);
  rmSync(ref.transcriptPath);
  expect(readSessionTail(databasePath, ref)).toHaveLength(2);
});

test("a transcript caught mid-write never replaces a good copy", () => {
  const ref = session("s1", line("user", "keep me"));
  keepTranscriptCopy(databasePath, ref);

  writeFileSync(ref.transcriptPath, `${line("user", "keep me")}{"type":"us`);
  const later = new Date(Date.now() + 5000);
  utimesSync(ref.transcriptPath, later, later);
  keepTranscriptCopy(databasePath, ref);
  rmSync(ref.transcriptPath);
  expect(readSessionTail(databasePath, ref)).toEqual([
    { role: "user", text: "keep me" },
  ]);
});

test("nothing anywhere is null, not an empty conversation", () => {
  const ref = session("s1", line("user", "x"));
  rmSync(ref.transcriptPath);
  expect(keepTranscriptCopy(databasePath, ref)).toBe(false);
  expect(hasTranscriptCopy(databasePath, ref)).toBe(false);
  expect(readSessionTail(databasePath, ref)).toBeNull();
});

test("a session id cannot steer the copy outside the store", () => {
  const path = transcriptCopyPath(databasePath, {
    id: "../../escape",
    tool: "claude",
  });
  expect(dirname(path)).toBe(join(dir, "store", "transcripts", "claude"));
});

test("a batch stops at its budget and survives a bad transcript", () => {
  const good = session("good", line("user", "hello"));
  keepTranscriptCopies(databasePath, [good], 0);
  expect(existsSync(transcriptCopyPath(databasePath, good))).toBe(false);

  // A directory squatting on the copy's path makes the first write throw.
  const bad = session("bad", line("user", "x"));
  mkdirSync(join(transcriptCopyPath(databasePath, bad), "x"), {
    recursive: true,
  });
  keepTranscriptCopies(databasePath, [bad, good], Infinity);
  expect(hasTranscriptCopy(databasePath, good)).toBe(true);
});

test("turning keep-conversations off stops new copies and leaves old ones readable", () => {
  const before = session("before", line("user", "kept earlier"));
  keepTranscriptCopies(databasePath, [before], Infinity);
  updateConfigFile(databasePath, { keepConversations: false });

  const after = session("after", line("user", "do not keep"));
  keepTranscriptCopies(databasePath, [before, after], Infinity);
  expect(hasTranscriptCopy(databasePath, after)).toBe(false);
  rmSync(before.transcriptPath);
  expect(readSessionTail(databasePath, before)).toHaveLength(1);

  updateConfigFile(databasePath, { keepConversations: undefined });
  keepTranscriptCopies(databasePath, [after], Infinity);
  expect(hasTranscriptCopy(databasePath, after)).toBe(true);
});

test("settings that cannot be read never cause a copy", () => {
  const ref = session("s1", line("user", "x"));
  mkdirSync(dirname(databasePath), { recursive: true });
  for (const content of ["not json", '{"keepConversations":"false"}']) {
    writeFileSync(resolveConfigPath(databasePath), content);
    keepTranscriptCopies(databasePath, [ref], Infinity);
    expect(hasTranscriptCopy(databasePath, ref)).toBe(false);
  }
});
