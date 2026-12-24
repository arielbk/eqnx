import { expect, test } from "vitest";
import {
  docConflictPath,
  isDocConflictPath,
  isInternalDocPath,
  syncDocPathProblem,
} from "./doc-sync-paths.ts";

test.each(["spec.md", "nested/deep/spec.md", "a b (1).md", "é.md", "..notes"])(
  "accepts %j",
  (path) => expect(syncDocPathProblem(path)).toBeNull(),
);

test.each([
  "",
  "/etc/passwd",
  "../escape.md",
  "a/../../escape.md",
  "a//b.md",
  "./a.md",
  "a/",
  "a\\b.md",
  "C:/windows.md",
  "nul\u0000.md",
  "line\nbreak.md",
  "e\u0301.md",
  "x".repeat(513),
  undefined,
])("refuses %j", (path) => expect(syncDocPathProblem(path)).not.toBeNull());

test("a conflict file sits beside its doc and is recognised as one", () => {
  expect(docConflictPath("nested/spec.md")).toBe(
    "nested/spec.eqnx-cloud-conflict.md",
  );
  expect(docConflictPath("Makefile", 2)).toBe("Makefile.eqnx-cloud-conflict-2");
  expect(docConflictPath("shot.png", 1, ".md")).toBe(
    "shot.eqnx-cloud-conflict.md",
  );
  for (const path of [
    docConflictPath("nested/spec.md"),
    docConflictPath("Makefile", 2),
    docConflictPath(`${"é".repeat(120)}.md`),
  ]) {
    expect(isDocConflictPath(path)).toBe(true);
    expect(isInternalDocPath(path)).toBe(true);
    expect(Buffer.byteLength(path.split("/").pop()!)).toBeLessThan(255);
  }
  expect(isDocConflictPath("cloud-conflict.md")).toBe(false);
});
