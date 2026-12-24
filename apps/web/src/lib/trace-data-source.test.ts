// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import {
  requiredCapability,
  SameOriginTraceSource,
} from "./trace-data-source.ts";

afterEach(() => vi.restoreAllMocks());

test("the same-origin source preserves the bundled board API", async () => {
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(null, { status: 200 }));
  const source = new SameOriginTraceSource();

  await source.request("/api/tasks");

  expect(source.capabilities).toMatchObject({
    taskDetails: true,
    taskMutations: true,
    docEdits: true,
    taskExports: true,
    account: true,
    sync: true,
  });
  expect(fetchMock).toHaveBeenCalledWith("/api/tasks");
});

test.each([
  ["/api/tasks", null],
  ["/api/tasks/a/timeline", "taskDetails"],
  ["/api/tasks/a/docs?path=plan.md", "taskDetails"],
  ["/api/tasks/a/docs/checkbox", "docEdits"],
  ["/api/tasks/a/docs/move", "docEdits"],
  ["/api/tasks/a/export?transcripts=1", "taskExports"],
  ["/api/tasks/a/pin", "taskMutations"],
  ["/api/tasks/a/dismiss-archive-suggestion", "archiveSuggestions"],
  ["/api/sync/status", "sync"],
  ["/api/local-auth/transfers", "keyTransfer"],
  ["/api/local-auth/logout", "accountSignOut"],
  ["/api/connected-apps/x/disconnect", "connectedApps"],
])("%s needs %s", (path, capability) => {
  expect(requiredCapability(path)).toBe(capability);
});
