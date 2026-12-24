// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { TaskTimeline, TaskTimelineItem } from "@trace/core/browser";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { countNewerDocs, LatestDocs } from "./LatestDocs.tsx";

type DocItem = Extract<TaskTimelineItem, { type: "doc" }>;

const STATE_DATE = "2026-10-20T08:00:00.000Z";
const EDIT_DATE = "2026-10-22T08:00:00.000Z";
const NOW = new Date("2026-10-24T08:00:00.000Z");

function documentItem(
  name: string,
  doc: Partial<DocItem["doc"]> = {},
  file: Partial<Pick<DocItem, "createdAt" | "modifiedAt" | "sizeBytes">> = {},
): DocItem {
  const createdAt = file.createdAt ?? "2026-10-12T08:00:00.000Z";
  return {
    type: "doc",
    createdAt,
    doc: {
      taskId: "task-1",
      path: `/task/docs/${name}`,
      createdAt,
      ...doc,
    },
    sizeBytes: 1024,
    ...file,
  };
}

function timeline(items: TaskTimelineItem[]): TaskTimeline {
  return {
    task: {
      id: "task-1",
      projectId: "project-1",
      projectRoot: "/project",
      projectSlug: "project",
      slug: "workshop",
      title: "Workshop",
      createdAt: STATE_DATE,
      archivedAt: null,
      pinnedAt: null,
    },
    items,
    lastActivityAt: EDIT_DATE,
    stateUpdatedAt: STATE_DATE,
    tokenTotals: {
      inputTokens: 0,
      outputTokens: 0,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
      totalTokens: 0,
    },
  };
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", (media: string) => ({
    media,
    matches: media.includes("min-width"),
    addEventListener() {},
    removeEventListener() {},
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("Latest docs uses file updates for recency and freshness, keeping older responses compatible", async () => {
  const updated = documentItem(
    "edited.md",
    { title: "Listener notes", description: "Notes for the second cut" },
    { modifiedAt: EDIT_DATE },
  );
  const old = Array.from({ length: 5 }, (_, i) => documentItem(`old-${i}.md`));
  const legacy = documentItem("legacy.md", {}, { createdAt: STATE_DATE });
  const data = timeline([...old, legacy, updated]);
  const onOpenDoc = vi.fn();
  const user = userEvent.setup();

  render(
    <LatestDocs timeline={data} now={NOW} onOpenDoc={onOpenDoc} />,
  );

  const rows = screen.getAllByRole("listitem");
  expect(rows).toHaveLength(5);
  const editedRow = within(rows[0]!);
  expect(editedRow.getByText("Listener notes")).toBeInTheDocument();
  expect(editedRow.getByText("Notes for the second cut")).toBeInTheDocument();
  expect(editedRow.getByText("Oct 22")).toBeInTheDocument();
  expect(editedRow.getByTitle("Newer than state")).toBeInTheDocument();
  expect(countNewerDocs(data)).toBe(1);

  const editedButton = editedRow.getByRole("button", { name: "View edited.md" });
  await user.click(editedButton);
  expect(onOpenDoc).toHaveBeenCalledWith(editedButton, updated.doc.path);
  await user.click(screen.getByRole("button", { name: "All 7" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(7);
});

test("missing and other-checkout documents expose their distinct status and reuse the document viewer", async () => {
  const missing = documentItem("gone.md", {}, { sizeBytes: null });
  const elsewhere = documentItem("levels.md", {
    path: "/checkout/docs/session-2-analysis/levels.md",
    promoted: {
      repoPath: "docs/session-2-analysis/levels.md",
      pointerPath: "/task/docs/levels.md.eqnx-pointer.json",
      missing: false,
      otherCheckout: "/checkout",
    },
  });
  const data = timeline([missing, elsewhere]);
  const onOpenDoc = vi.fn();
  const user = userEvent.setup();
  render(<LatestDocs timeline={data} onOpenDoc={onOpenDoc} />);

  expect(screen.getByText("1 missing")).toBeInTheDocument();
  const locate = screen.getByRole("button", { name: "Locate gone.md" });
  expect(locate).toHaveAccessibleDescription("Not found where it was registered");
  await user.click(locate);
  expect(onOpenDoc).toHaveBeenCalledWith(locate, missing.doc.path);

  expect(screen.getByText("session-2-analysis/levels.md")).toBeInTheDocument();
  const otherCheckout = screen.getByRole("button", { name: "View levels.md" });
  expect(otherCheckout).toHaveAccessibleDescription("Other checkout · read-only here");
  await user.click(otherCheckout);
  expect(onOpenDoc).toHaveBeenCalledWith(otherCheckout, elsewhere.doc.path);
});
