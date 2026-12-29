// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  act,
  fireEvent,
  render as renderIntoDocument,
  screen,
  within,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToStaticMarkup as renderMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import {
  createMemoryRouter,
  Link,
  MemoryRouter,
  RouterProvider,
  Route,
  Routes,
  useLocation,
} from "react-router";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";
import type { TaskSummary, TaskTimeline } from "@trace/core";
import type { ParsedStateMd } from "@trace/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LeftOffPanel, TaskPage, TaskTimelineView } from "./TaskPage.tsx";

// The board mounts everything under one query client — the shared header's
// account menu reads local sync status — so these renders provide one too.
function withQueryClient(ui: ReactNode) {
  return (
    <QueryClientProvider client={makeQueryClient()}>{ui}</QueryClientProvider>
  );
}

function render(ui: ReactNode) {
  return renderIntoDocument(withQueryClient(ui));
}

function renderToStaticMarkup(ui: ReactNode) {
  return renderMarkup(withQueryClient(ui));
}

// The shared header polls `/api/sync/status` alongside whatever a page fetches,
// so tests route responses by URL rather than by call order.
function routedFetch(
  routes: Array<[(url: string) => boolean, () => unknown]>,
): ReturnType<typeof vi.fn> {
  return vi.fn().mockImplementation(async (input: unknown) => {
    const url = String(input);
    const match = routes.find(([test]) => test(url));
    return match
      ? match[1]()
      : new Response("{}", {
          status: 200,
          headers: { "content-type": "application/json" },
        });
  });
}

let phone = false;
afterEach(() => {
  phone = false;
});

beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      // A desktop too narrow for the sidebar or a second pane.
      matches: !phone && query.includes("min-width: 768px"),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
  Object.defineProperty(globalThis, "ResizeObserver", {
    configurable: true,
    value: class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  });
});

beforeEach(() => {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
    writable: true,
    configurable: true,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

/** The button that opens a session row; its rows are newest first. */
function sessionToggle(index = 0) {
  const row = screen.getAllByTestId("timeline-session-row")[index]!;
  return row.querySelector<HTMLElement>("button[aria-expanded]")!;
}

test("TaskTimelineView renders tool marks and readable model names", () => {
  const timeline: TaskTimeline = {
    task: {
      id: "task-1",
      slug: "usable-v1",
      title: "usable v1",
      projectRoot: "/work/trace-v2",
      projectId: "project-trace-v2",
      projectSlug: "trace-v2",
      createdAt: "2026-05-29T00:00:00.000Z",
      archivedAt: null,
      pinnedAt: null,
    },
    items: [
      {
        type: "session",
        createdAt: "2026-05-29T00:01:00.000Z",
        session: {
          id: "session-1",
          transcriptPath: "/tmp/session-1.jsonl",
          tool: "claude",
          model: "claude-opus-4-7",
          title: null,
          taskId: "task-1",
          parentSessionId: null,
          origin: "root",
          subagentType: null,
          agentId: null,
          tokenTotals: {
            inputTokens: 10,
            outputTokens: 5,
            cacheCreationInputTokens: 0,
            cacheReadInputTokens: 0,
            totalTokens: 15,
          },
          createdAt: "2026-05-29T00:01:00.000Z",
        },
        sessionName: null,
        fromAnotherMachine: false,
      },
      {
        type: "session",
        createdAt: "2026-05-29T00:02:00.000Z",
        session: {
          id: "session-2",
          transcriptPath: "/tmp/session-2.jsonl",
          tool: "codex",
          model: null,
          title: null,
          taskId: "task-1",
          parentSessionId: null,
          origin: "root",
          subagentType: null,
          agentId: null,
          tokenTotals: {
            inputTokens: 7,
            outputTokens: 3,
            cacheCreationInputTokens: 0,
            cacheReadInputTokens: 0,
            totalTokens: 10,
          },
          createdAt: "2026-05-29T00:02:00.000Z",
        },
        sessionName: null,
        fromAnotherMachine: false,
      },
      {
        type: "doc",
        createdAt: "2026-05-29T00:03:00.000Z",
        doc: {
          taskId: "task-1",
          path: "/work/trace-v2/docs/plan.md",
          createdAt: "2026-05-29T00:03:00.000Z",
        },
        sizeBytes: null,
      },
    ],
    lastActivityAt: "2026-05-29T00:00:00.000Z",
    tokenTotals: {
      inputTokens: 17,
      outputTokens: 8,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
      totalTokens: 25,
    },
  };

  const { container } = render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );
  fireEvent.click(sessionToggle(0));
  fireEvent.click(sessionToggle(1));
  const html = container.innerHTML;

  // Each entry type carries an inline SVG icon, not a text tag.
  expect(html).toContain("<svg");
  expect(html).toContain("type-icon type-icon-claude");
  expect(html).toContain("type-icon type-icon-codex");
  expect(html).not.toContain("tool-tag");
  // Claude uses its product color mark, not the old hand-drawn spoke glyph.
  expect(html).toContain("M4.709 15.955");
  expect(html).not.toContain('x2="21"');
  // Codex uses the product color mark, not the old angle-bracket code glyph.
  expect(html).toContain("M9.064 3.344");
  expect(html).not.toContain("M19.503 0H4.496");
  expect(html).not.toContain("points=&quot;9 8 5 12 9 16&quot;");
  // Model chip renders only when a model is known — no em dash fallback pill.
  // The raw model ID is formatted into a human-readable display name.
  expect(html).toContain("Opus 4.7");
  expect(html).not.toContain("claude-opus-4-7");
  expect(html).not.toMatch(/rounded-full[^>]*>—</);
  // Per-session tokens show the input/output split, not the cache-inflated total.
  expect(html).toContain("10 in");
  expect(html).toContain("5 out");
});

test("TaskTimelineView renders the Cursor brand mark for a cursor session", () => {
  const timeline: TaskTimeline = {
    task: {
      id: "task-1",
      slug: "cursor-task",
      title: "Cursor task",
      projectRoot: "/work/trace-v2",
      projectId: "project-trace-v2",
      projectSlug: "trace-v2",
      createdAt: "2026-06-11T00:00:00.000Z",
      archivedAt: null,
      pinnedAt: null,
    },
    items: [
      {
        type: "session",
        createdAt: "2026-06-11T00:01:00.000Z",
        session: {
          id: "cursor-session",
          transcriptPath: "cursor:cursor-session",
          tool: "cursor",
          model: "claude-opus-4-7",
          title: null,
          taskId: "task-1",
          parentSessionId: null,
          origin: "root",
          subagentType: null,
          agentId: null,
          tokenTotals: {
            inputTokens: 0,
            outputTokens: 0,
            cacheCreationInputTokens: 0,
            cacheReadInputTokens: 0,
            totalTokens: 0,
          },
          createdAt: "2026-06-11T00:01:00.000Z",
        },
        sessionName: null,
        fromAnotherMachine: false,
      },
    ],
    lastActivityAt: "2026-06-11T00:00:00.000Z",
    tokenTotals: {
      inputTokens: 0,
      outputTokens: 0,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
      totalTokens: 0,
    },
  };

  const html = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  // The cursor session carries its own labeled type icon, using Cursor's app
  // icon asset — not the placeholder arrow or a recolored cube.
  expect(html).toContain("type-icon type-icon-cursor");
  expect(html).toContain('aria-label="Cursor session"');
  expect(html).toContain("cursor-icon-light.png");
  expect(html).toContain("cursor-icon-dark.png");
  expect(html).not.toContain("M5 3l14 8-6 1.6L9.6 18z");
  expect(html).not.toContain("cursor-icon-gradient");
});

test("TaskTimelineView labels uncaptured session token totals as unavailable", () => {
  const timeline: TaskTimeline = {
    task: {
      id: "task-1",
      slug: "codex-re-entry-support",
      title: "Codex re-entry support",
      projectRoot: "/work/trace-v2",
      projectId: "project-trace-v2",
      projectSlug: "trace-v2",
      createdAt: "2026-06-11T00:00:00.000Z",
      archivedAt: null,
      pinnedAt: null,
    },
    items: [
      {
        type: "session",
        createdAt: "2026-06-11T00:01:00.000Z",
        session: {
          id: "codex-session",
          transcriptPath: "codex:codex-session",
          tool: "codex",
          model: null,
          title: null,
          taskId: "task-1",
          parentSessionId: null,
          origin: "root",
          subagentType: null,
          agentId: null,
          tokenTotals: {
            inputTokens: 0,
            outputTokens: 0,
            cacheCreationInputTokens: 0,
            cacheReadInputTokens: 0,
            totalTokens: 0,
          },
          createdAt: "2026-06-11T00:01:00.000Z",
        },
        sessionName: null,
        fromAnotherMachine: false,
      },
    ],
    lastActivityAt: "2026-05-29T00:00:00.000Z",
    tokenTotals: {
      inputTokens: 0,
      outputTokens: 0,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
      totalTokens: 0,
    },
  };

  const { container } = render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );
  fireEvent.click(sessionToggle());
  const html = container.innerHTML;

  expect(html).toContain("tokens unavailable");
  expect(html).not.toContain("0 in");
  expect(html).not.toContain("0 out");
  expect(html).not.toContain('data-testid="session-cost"');
});

test("TaskTimelineView renders relative timestamps, never raw ISO strings", () => {
  const now = new Date("2026-05-29T00:05:00.000Z");
  const timeline: TaskTimeline = {
    task: {
      id: "task-1",
      slug: "usable-v1",
      title: "usable v1",
      projectRoot: "/work/trace-v2",
      projectId: "project-trace-v2",
      projectSlug: "trace-v2",
      createdAt: "2026-05-29T00:00:00.000Z",
      archivedAt: null,
      pinnedAt: null,
    },
    items: [
      {
        type: "doc",
        createdAt: "2026-05-29T00:03:00.000Z",
        doc: {
          taskId: "task-1",
          path: "/work/trace-v2/docs/plan.md",
          createdAt: "2026-05-29T00:03:00.000Z",
        },
        sizeBytes: null,
      },
    ],
    lastActivityAt: "2026-05-29T00:00:00.000Z",
    tokenTotals: {
      inputTokens: 0,
      outputTokens: 0,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
      totalTokens: 0,
    },
  };

  const html = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} now={now} />
    </MemoryRouter>,
  );

  expect(html).toContain("2m ago");
  // No raw ISO timestamp leaks into the rendered output.
  expect(html).not.toContain("2026-05-29T00:03:00.000Z");
});

test("TaskTimelineView shows root resume commands and doc paths as copy chips", () => {
  const transcriptPath = "/Users/me/.trace/sessions/session-abc.jsonl";
  const docPath = "/work/trace-v2/docs/web-redesign/web-redesign.tasks.md";
  const timeline: TaskTimeline = {
    task: {
      id: "task-1",
      slug: "usable-v1",
      title: "usable v1",
      projectRoot: "/work/trace-v2",
      projectId: "project-trace-v2",
      projectSlug: "trace-v2",
      createdAt: "2026-05-29T00:00:00.000Z",
      archivedAt: null,
      pinnedAt: null,
    },
    items: [
      {
        type: "session",
        createdAt: "2026-05-29T00:01:00.000Z",
        session: {
          id: "session-1",
          transcriptPath,
          tool: "claude",
          model: "claude-opus-4-7",
          title: null,
          taskId: "task-1",
          parentSessionId: null,
          origin: "root",
          subagentType: null,
          agentId: null,
          tokenTotals: {
            inputTokens: 10,
            outputTokens: 5,
            cacheCreationInputTokens: 0,
            cacheReadInputTokens: 0,
            totalTokens: 15,
          },
          createdAt: "2026-05-29T00:01:00.000Z",
        },
        sessionName: null,
        fromAnotherMachine: false,
      },
      {
        type: "doc",
        createdAt: "2026-05-29T00:03:00.000Z",
        doc: {
          taskId: "task-1",
          path: docPath,
          createdAt: "2026-05-29T00:03:00.000Z",
        },
        sizeBytes: null,
      },
    ],
    lastActivityAt: "2026-05-29T00:00:00.000Z",
    tokenTotals: {
      inputTokens: 10,
      outputTokens: 5,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
      totalTokens: 15,
    },
  };

  const html = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  // Root sessions expose a resume command instead of their transcript path;
  // an unnamed root falls back to "Untitled session" as its title, matching
  // the task list's "Untitled task" fallback.
  expect(html).toContain(">Untitled session<");
  expect(html).toContain(">Resume<");
  expect(html).toContain(`title="claude --resume session-1"`);
  expect(html).not.toContain(">session-abc.jsonl<");
  expect(html).not.toContain(`title="${transcriptPath}"`);
  expect(html).not.toContain(
    "Copy /Users/me/.trace/sessions/session-abc.jsonl",
  );
  expect(html).toContain(">web-redesign.tasks.md<");
  expect(html).toContain(`title="${docPath}"`);
  // The full paths never render as bare body text.
  expect(html).not.toContain(`>${transcriptPath}<`);
  expect(html).not.toContain(`>${docPath}<`);
});

test("TaskTimelineView doc row leads with resolved title + description, path demoted", () => {
  const docPath = "/work/trace-v2/docs/web-redesign/plan.md";
  const timeline: TaskTimeline = {
    task: {
      id: "task-1",
      slug: "usable-v1",
      title: "usable v1",
      projectRoot: "/work/trace-v2",
      projectId: "project-trace-v2",
      projectSlug: "trace-v2",
      createdAt: "2026-05-29T00:00:00.000Z",
      archivedAt: null,
      pinnedAt: null,
    },
    items: [
      {
        type: "doc",
        createdAt: "2026-05-29T00:03:00.000Z",
        doc: {
          taskId: "task-1",
          path: docPath,
          createdAt: "2026-05-29T00:03:00.000Z",
          title: "Web redesign plan",
          description: "Phased rollout of the new board layout",
        },
        sizeBytes: null,
      },
    ],
    lastActivityAt: "2026-05-29T00:00:00.000Z",
    tokenTotals: {
      inputTokens: 0,
      outputTokens: 0,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
      totalTokens: 0,
    },
  };

  const html = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  // Resolved title leads the row; the description renders beneath it.
  expect(html).toContain("Web redesign plan");
  expect(html).toContain("Phased rollout of the new board layout");
  // The description is capped to a single line, with the full text on hover so
  // a clamped one is still readable.
  expect(html).toContain("truncate");
  expect(html).toContain('title="Phased rollout of the new board layout"');
  expect(html).toContain(`aria-label="Copy ${docPath}"`);
  expect(html).toContain(`title="${docPath}"`);
  expect(html).not.toContain(`>${docPath}<`);
});

test("TaskTimelineView doc row falls back to filename and omits an empty description", () => {
  const docPath = "/work/trace-v2/docs/notes.md";
  const timeline: TaskTimeline = {
    task: {
      id: "task-1",
      slug: "usable-v1",
      title: "usable v1",
      projectRoot: "/work/trace-v2",
      projectId: "project-trace-v2",
      projectSlug: "trace-v2",
      createdAt: "2026-05-29T00:00:00.000Z",
      archivedAt: null,
      pinnedAt: null,
    },
    items: [
      {
        type: "doc",
        createdAt: "2026-05-29T00:03:00.000Z",
        doc: {
          taskId: "task-1",
          path: docPath,
          createdAt: "2026-05-29T00:03:00.000Z",
        },
        sizeBytes: null,
      },
    ],
    lastActivityAt: "2026-05-29T00:00:00.000Z",
    tokenTotals: {
      inputTokens: 0,
      outputTokens: 0,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
      totalTokens: 0,
    },
  };

  const html = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  // With no explicit title the filename is the floor.
  expect(html).toContain(">notes.md<");
  // No description element renders when there is none.
  expect(html).not.toContain("timeline-doc-description");
});

test("TaskTimelineView stat cards show the cache split, compact with exact on hover", () => {
  const timeline: TaskTimeline = {
    task: {
      id: "task-1",
      slug: "usable-v1",
      title: "usable v1",
      projectRoot: "/work/trace-v2",
      projectId: "project-trace-v2",
      projectSlug: "trace-v2",
      createdAt: "2026-05-29T00:00:00.000Z",
      archivedAt: null,
      pinnedAt: null,
    },
    items: [],
    lastActivityAt: "2026-05-29T00:00:00.000Z",
    tokenTotals: {
      inputTokens: 81123,
      outputTokens: 5,
      cacheCreationInputTokens: 999,
      cacheReadInputTokens: 1_000_000,
      totalTokens: 16_317_514,
    },
  };

  const { container } = render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Details" }));
  const html = container.innerHTML;

  // The total stays on the usage line; Details opens the split.
  expect(html).toContain("Total");
  expect(html).toContain(">In<");
  expect(html).toContain(">Out<");
  expect(html).toContain(">Cache read<");
  expect(html).toContain(">Cache written<");
  expect(html).toContain('title="1000000">1.0M<');
  expect(html).toContain('title="999">999<');
  expect(html).not.toContain("+999");

  // "Total" is fresh spend (input + output), matching the main task list — the
  // cache-inflated grand total does not headline the summary.
  expect(html).toContain('title="81128"'); // 81123 + 5
  expect(html).not.toContain(">16.3M<");
  expect(html).not.toContain('title="16317514"');

  // Values render compactly with the exact integer available on hover.
  expect(html).toContain(">81.1K<");
  expect(html).toContain('title="1000000"');
  // No raw multi-thousand integer is rendered as bare card text.
  expect(html).not.toContain(">16317514<");
});

test("TaskTimelineView header has a copy re-enter prompt button, no slug text, no UUID chip", () => {
  const fullId = "0e1d2c3b-4a59-6879-8a7b-6c5d4e3f2a1b";
  const timeline: TaskTimeline = {
    task: {
      id: fullId,
      slug: "usable-v1",
      title: "usable v1",
      projectRoot: "/work/trace-v2",
      projectId: "project-trace-v2",
      projectSlug: "trace-v2",
      createdAt: "2026-05-29T00:00:00.000Z",
      archivedAt: null,
      pinnedAt: null,
    },
    items: [],
    lastActivityAt: "2026-05-29T00:00:00.000Z",
    tokenTotals: {
      inputTokens: 0,
      outputTokens: 0,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
      totalTokens: 0,
    },
  };

  const html = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  // Copy re-enter prompt button is present; title attribute HTML-encodes the inner quotes.
  expect(html).toContain(
    'title="Re-enter the eqnx task &quot;usable v1&quot; (usable-v1)"',
  );
  expect(html).toContain("Copy re-enter prompt");
  // No raw UUID chip in the header.
  expect(html).not.toContain(`title="${fullId}"`);
  expect(html).not.toContain(">0e1d2c3b<");
  // Slug is not rendered as visible text in the header.
  expect(html).not.toContain('class="task-slug"');
});

test("TaskTimelineView renders the task description under the title when present", () => {
  const description = "Rework the checkout into a multi-step wizard";
  const timeline: TaskTimeline = {
    task: {
      id: "task-1",
      slug: "usable-v1",
      title: "usable v1",
      projectRoot: "/work/trace-v2",
      projectId: "project-trace-v2",
      projectSlug: "trace-v2",
      createdAt: "2026-05-29T00:00:00.000Z",
      archivedAt: null,
      pinnedAt: null,
      description,
    },
    items: [],
    lastActivityAt: "2026-05-29T00:00:00.000Z",
    tokenTotals: {
      inputTokens: 0,
      outputTokens: 0,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
      totalTokens: 0,
    },
  };

  const html = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  expect(html).toContain('data-testid="task-description"');
  expect(html).toContain(description);
});

test("TaskTimelineView omits the description block when absent", () => {
  const timeline: TaskTimeline = {
    task: {
      id: "task-1",
      slug: "usable-v1",
      title: "usable v1",
      projectRoot: "/work/trace-v2",
      projectId: "project-trace-v2",
      projectSlug: "trace-v2",
      createdAt: "2026-05-29T00:00:00.000Z",
      archivedAt: null,
      pinnedAt: null,
    },
    items: [],
    lastActivityAt: "2026-05-29T00:00:00.000Z",
    tokenTotals: {
      inputTokens: 0,
      outputTokens: 0,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
      totalTokens: 0,
    },
  };

  const html = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  expect(html).not.toContain('data-testid="task-description"');
});

test("TaskTimelineView omits cost on an unpriced session, never $0.00", () => {
  const timeline: TaskTimeline = {
    ...baseTimeline(),
    items: [
      sessionTimelineItem({
        id: "unknown-model",
        createdAt: "2026-05-29T00:01:00.000Z",
        model: "codex-auto-review",
        tokenTotals: {
          inputTokens: 1_000_000,
          outputTokens: 0,
          totalTokens: 1_000_000,
        },
      }),
    ],
  };

  const { container } = render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );
  fireEvent.click(sessionToggle());
  const html = container.innerHTML;

  expect(html).toContain("0 out");
  expect(html).not.toContain('data-testid="session-cost"');
  expect(html).not.toContain("$0.00");
});

test("TaskTimelineView shows a dollar figure beside a priced session's tokens", () => {
  const timeline: TaskTimeline = {
    ...baseTimeline(),
    items: [
      sessionTimelineItem({
        id: "haiku-session",
        createdAt: "2026-05-29T00:01:00.000Z",
        model: "claude-haiku-4-5",
        tokenTotals: {
          inputTokens: 1_000_000,
          outputTokens: 0,
          totalTokens: 1_000_000,
        },
      }),
    ],
  };

  const { container } = render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );
  fireEvent.click(sessionToggle());
  fireEvent.click(screen.getByRole("button", { name: "Details" }));
  const html = container.innerHTML;

  expect(html).toContain("0 out");
  expect(html).toMatch(/data-testid="session-cost"[^>]*>\$1\.00</);
  expect(html).toMatch(/data-testid="task-cost"[^>]*>\$1\.00</);
  expect(html).not.toContain('data-testid="task-cost-partial"');
});

test("TokenSummary warns on the Cost label when some sessions are unpriced", () => {
  const timeline: TaskTimeline = {
    ...baseTimeline(),
    items: [
      sessionTimelineItem({
        id: "priced",
        createdAt: "2026-05-29T00:01:00.000Z",
        model: "claude-haiku-4-5",
        tokenTotals: {
          inputTokens: 1_000_000,
          outputTokens: 0,
          totalTokens: 1_000_000,
        },
      }),
      sessionTimelineItem({
        id: "unpriced",
        createdAt: "2026-05-29T00:02:00.000Z",
        model: "codex-auto-review",
        tokenTotals: {
          inputTokens: 2_000_000,
          outputTokens: 0,
          totalTokens: 2_000_000,
        },
      }),
    ],
  };

  const { container } = render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Details" }));
  const html = container.innerHTML;

  expect(html).toMatch(/data-testid="task-cost"[^>]*>\$1\.00</);
  expect(html).toContain('data-testid="task-cost-partial"');
  expect(html).toContain("1 of 2 sessions priced");
  expect(html).not.toContain("list-price equivalent");
  expect(html).not.toContain("$0.00");
});

test("TokenSummary renders n/a for an all-unpriced task total, never $0.00", () => {
  const timeline: TaskTimeline = {
    ...baseTimeline(),
    items: [
      sessionTimelineItem({
        id: "unknown-a",
        createdAt: "2026-05-29T00:01:00.000Z",
        model: "codex-auto-review",
        tokenTotals: {
          inputTokens: 1_000_000,
          outputTokens: 0,
          totalTokens: 1_000_000,
        },
      }),
      sessionTimelineItem({
        id: "unknown-b",
        createdAt: "2026-05-29T00:02:00.000Z",
        model: null,
        tokenTotals: {
          inputTokens: 500_000,
          outputTokens: 0,
          totalTokens: 500_000,
        },
      }),
    ],
  };

  const { container } = render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Details" }));
  const html = container.innerHTML;

  expect(html).toMatch(/data-testid="task-cost"[^>]*>n\/a</);
  expect(html).not.toContain('data-testid="task-cost-partial"');
  expect(html).not.toContain("$0.00");
  expect(html).not.toContain("list-price equivalent");
});

test("TaskTimelineView shows the project slug in the header breadcrumb", () => {
  const timeline: TaskTimeline = {
    task: {
      id: "task-1",
      slug: "usable-v1",
      title: "usable v1",
      projectRoot: "/Users/me/Projects/renamed-checkout",
      projectId: "project-my-cool-app",
      projectSlug: "my-cool-app",
      createdAt: "2026-05-29T00:00:00.000Z",
      archivedAt: null,
      pinnedAt: null,
    },
    items: [],
    lastActivityAt: "2026-05-29T00:00:00.000Z",
    tokenTotals: {
      inputTokens: 0,
      outputTokens: 0,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
      totalTokens: 0,
    },
  };

  const html = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  expect(html).toContain("my-cool-app");
  expect(html).not.toContain("renamed-checkout");
});

test("TaskTimelineView keeps path-only projects in the breadcrumb by slug", () => {
  const timeline: TaskTimeline = {
    task: {
      id: "task-1",
      slug: "usable-v1",
      title: "usable v1",
      projectRoot: "",
      projectId: "project-pathless",
      projectSlug: "pathless-project",
      createdAt: "2026-05-29T00:00:00.000Z",
      archivedAt: null,
      pinnedAt: null,
    },
    items: [],
    lastActivityAt: "2026-05-29T00:00:00.000Z",
    tokenTotals: {
      inputTokens: 0,
      outputTokens: 0,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
      totalTokens: 0,
    },
  };

  const html = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  expect(html).toContain("pathless-project");
  expect(html).toContain('href="/tasks?project=pathless-project"');
  expect(html).not.toContain('href="/tasks?project=project-pathless"');
});

test("TaskTimelineView renders a sessionless doc-only task with zero token totals", () => {
  const timeline: TaskTimeline = {
    task: {
      id: "task-2",
      slug: "captured-findings",
      title: "Captured findings",
      projectRoot: "/work/trace-v2",
      projectId: "project-trace-v2",
      projectSlug: "trace-v2",
      createdAt: "2026-06-03T00:00:00.000Z",
      archivedAt: null,
      pinnedAt: null,
    },
    items: [
      {
        type: "doc",
        createdAt: "2026-06-03T00:00:00.000Z",
        doc: {
          taskId: "task-2",
          path: "/home/u/.trace/tasks/task-2/docs/findings.md",
          createdAt: "2026-06-03T00:00:00.000Z",
        },
        sizeBytes: 12544,
      },
    ],
    lastActivityAt: "2026-05-29T00:00:00.000Z",
    tokenTotals: {
      inputTokens: 0,
      outputTokens: 0,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
      totalTokens: 0,
    },
  };

  const { container } = render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Details" }));
  const html = container.innerHTML;

  expect(html).toContain("findings.md");
  // The doc's on-disk size renders as a compact, human-readable detail.
  expect(html).toContain("12.3 KB");
  expect(html).not.toContain("No timeline items found.");
  // Zero token totals still render (no session rows, no crash).
  expect(html).toContain("Token totals");
});

function baseTimeline(
  overrides: Partial<TaskTimeline["task"]> = {},
): TaskTimeline {
  return {
    task: {
      id: "task-1",
      slug: "usable-v1",
      title: "usable v1",
      projectRoot: "/work/trace-v2",
      projectId: "project-trace-v2",
      projectSlug: "trace-v2",
      createdAt: "2026-05-29T00:00:00.000Z",
      archivedAt: null,
      pinnedAt: null,
      ...overrides,
    },
    items: [],
    lastActivityAt: "2026-05-29T00:00:00.000Z",
    tokenTotals: {
      inputTokens: 0,
      outputTokens: 0,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
      totalTokens: 0,
    },
  };
}

// A doc keeps a small task in the bento, where a session's subagents sit
// behind a disclosure. Without one, a thin task lists them openly.
const planDoc: TaskTimeline["items"][number] = {
  type: "doc",
  createdAt: "2026-05-29T00:00:30.000Z",
  doc: {
    taskId: "task-1",
    path: "/work/docs/plan.md",
    createdAt: "2026-05-29T00:00:30.000Z",
  },
  sizeBytes: 120,
};

function sessionTimelineItem({
  id,
  createdAt,
  tool = "claude",
  model = null,
  parentSessionId = null,
  origin = "root",
  subagentType = null,
  sessionName = id,
  fromAnotherMachine = false,
  tokenTotals,
}: {
  id: string;
  createdAt: string;
  tool?: "claude" | "codex";
  model?: string | null;
  parentSessionId?: string | null;
  origin?: "root" | "subagent" | "spawned";
  subagentType?: string | null;
  sessionName?: string | null;
  fromAnotherMachine?: boolean;
  tokenTotals?: Partial<
    Extract<
      TaskTimeline["items"][number],
      { type: "session" }
    >["session"]["tokenTotals"]
  >;
}): TaskTimeline["items"][number] {
  return {
    type: "session",
    createdAt,
    session: {
      id,
      transcriptPath: `/tmp/${id}.jsonl`,
      tool,
      model,
      title: null,
      taskId: "task-1",
      parentSessionId,
      origin,
      subagentType,
      agentId: null,
      tokenTotals: {
        inputTokens: 1,
        outputTokens: 1,
        cacheCreationInputTokens: 0,
        cacheReadInputTokens: 0,
        totalTokens: 2,
        ...tokenTotals,
      },
      createdAt,
    },
    sessionName,
    fromAnotherMachine,
  };
}

test("TaskTimelineView marks sessions that ran on another machine", () => {
  const timeline: TaskTimeline = {
    ...baseTimeline(),
    items: [
      sessionTimelineItem({
        id: "here",
        createdAt: "2026-05-29T00:01:00.000Z",
      }),
      sessionTimelineItem({
        id: "elsewhere",
        createdAt: "2026-05-29T00:02:00.000Z",
        fromAnotherMachine: true,
      }),
    ],
  };

  render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  const row = (name: string) =>
    screen
      .getByText(name)
      .closest<HTMLElement>("[data-testid='timeline-session-row']")!;
  expect(
    within(row("elsewhere")).getByText("Other machine"),
  ).toBeInTheDocument();
  expect(within(row("here")).queryByText("Other machine")).toBeNull();
});

test("TaskTimelineView offers no resume command for a session from another machine", () => {
  const timeline: TaskTimeline = {
    ...baseTimeline(),
    items: [
      sessionTimelineItem({
        id: "here",
        createdAt: "2026-05-29T00:01:00.000Z",
      }),
      sessionTimelineItem({
        id: "elsewhere",
        createdAt: "2026-05-29T00:02:00.000Z",
        fromAnotherMachine: true,
      }),
    ],
  };

  render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  // Its transcript isn't on this machine, so the copied command would fail.
  const row = (name: string) =>
    screen
      .getByText(name)
      .closest<HTMLElement>("[data-testid='timeline-session-row']")!;
  expect(
    within(row("elsewhere")).queryByTestId("timeline-row-resume"),
  ).toBeNull();
  expect(
    within(row("here")).getByTestId("timeline-row-resume"),
  ).toBeInTheDocument();
});

test("TaskTimelineView copies Claude and Codex resume commands from root rows", async () => {
  const timeline: TaskTimeline = {
    ...baseTimeline(),
    items: [
      sessionTimelineItem({
        id: "claude-root",
        createdAt: "2026-05-29T00:01:00.000Z",
        tool: "claude",
        sessionName: "Named Claude session",
        fromAnotherMachine: false,
      }),
      sessionTimelineItem({
        id: "codex-root",
        createdAt: "2026-05-29T00:02:00.000Z",
        tool: "codex",
        sessionName: null,
        fromAnotherMachine: false,
      }),
    ],
  };

  render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  fireEvent.click(screen.getByTitle("claude --resume claude-root"));
  fireEvent.click(screen.getByTitle("codex resume codex-root"));

  await waitFor(() => {
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      "claude --resume claude-root",
    );
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      "codex resume codex-root",
    );
  });
  expect(
    screen.queryByRole("button", { name: "Copy /tmp/claude-root.jsonl" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Copy /tmp/codex-root.jsonl" }),
  ).not.toBeInTheDocument();
});

test("TaskTimelineView swaps a session's date for Resume on hover", () => {
  const timeline: TaskTimeline = {
    ...baseTimeline(),
    items: [
      sessionTimelineItem({
        id: "claude-root",
        createdAt: "2026-05-29T00:01:00.000Z",
        sessionName: null,
        fromAnotherMachine: false,
      }),
    ],
  };

  render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  const time = screen.getByTestId("timeline-row-time");
  const resume = screen.getByTestId("timeline-row-resume");
  expect(time).toHaveClass("group-hover:opacity-0");
  expect(resume).toHaveClass("opacity-0", "group-hover:opacity-100");

  // An open row has its own copy action, so the date stays.
  fireEvent.click(sessionToggle());
  expect(screen.queryByTestId("timeline-row-resume")).toBeNull();
  expect(time).not.toHaveClass("group-hover:opacity-0");
  expect(
    screen.getByRole("button", { name: "Copy resume command" }),
  ).toBeInTheDocument();
});

test("TaskTimelineView omits resume and transcript copy controls from child rows", () => {
  const timeline: TaskTimeline = {
    ...baseTimeline(),
    items: [
      planDoc,
      sessionTimelineItem({
        id: "parent-session",
        createdAt: "2026-05-29T00:01:00.000Z",
      }),
      sessionTimelineItem({
        id: "subagent-session",
        createdAt: "2026-05-29T00:02:00.000Z",
        parentSessionId: "parent-session",
        origin: "subagent",
        subagentType: "researcher",
      }),
      sessionTimelineItem({
        id: "spawned-session",
        createdAt: "2026-05-29T00:03:00.000Z",
        parentSessionId: "parent-session",
        origin: "spawned",
        tool: "codex",
      }),
    ],
  };

  render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  fireEvent.click(sessionToggle());

  expect(
    screen.queryByRole("button", {
      name: "Copy claude --resume subagent-session",
    }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Copy codex resume spawned-session" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Copy /tmp/subagent-session.jsonl" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Copy /tmp/spawned-session.jsonl" }),
  ).not.toBeInTheDocument();
});

test("TaskTimelineView collapses a root's subagent fan behind a disclosure that toggles open", () => {
  const timeline: TaskTimeline = {
    ...baseTimeline(),
    items: [
      planDoc,
      sessionTimelineItem({
        id: "parent-session",
        createdAt: "2026-05-29T00:01:00.000Z",
      }),
      sessionTimelineItem({
        id: "subagent-session",
        createdAt: "2026-05-29T00:02:00.000Z",
        parentSessionId: "parent-session",
        origin: "subagent",
        subagentType: "researcher",
      }),
      sessionTimelineItem({
        id: "spawned-session",
        createdAt: "2026-05-29T00:03:00.000Z",
        parentSessionId: "parent-session",
        origin: "spawned",
      }),
    ],
  };

  render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  // Collapsed by default: only the parent shows. Its token lane covers the
  // whole fan.
  const toggle = sessionToggle();
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByText("parent-session")).toBeInTheDocument();
  expect(screen.queryByText("subagent-session")).not.toBeInTheDocument();
  expect(screen.queryByText("spawned-session")).not.toBeInTheDocument();

  expect(screen.getByTestId("session-tokens")).toHaveTextContent("6");

  // Opening the row reveals both children, leading each with its name.
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText(/1 subagent used 4/)).toBeInTheDocument();
  expect(screen.getByText("subagent-session")).toBeInTheDocument();
  expect(screen.getByText("spawned-session")).toBeInTheDocument();
  // The spawned child is tagged; subagent children lead with their type alone.
  expect(screen.getByText("· spawned")).toBeInTheDocument();
});

test("TaskTimelineView leads nameless child rows with their origin instead of a stacked path chip", () => {
  const namelessChild = (
    overrides: Partial<
      Extract<TaskTimeline["items"][number], { type: "session" }>["session"]
    >,
  ): TaskTimeline["items"][number] => ({
    type: "session",
    createdAt: "2026-05-29T00:02:00.000Z",
    session: {
      id: "child",
      transcriptPath: "/tmp/agent-OHuLCSQdcF.jsonl",
      tool: "claude",
      model: null,
      title: null,
      taskId: "task-1",
      parentSessionId: "parent-session",
      origin: "subagent",
      subagentType: "Explore",
      agentId: "OHuLCSQdcF",
      tokenTotals: {
        inputTokens: 0,
        outputTokens: 0,
        cacheCreationInputTokens: 0,
        cacheReadInputTokens: 0,
        totalTokens: 0,
      },
      createdAt: "2026-05-29T00:02:00.000Z",
      ...overrides,
    },
    sessionName: null,
    fromAnotherMachine: false,
  });

  const timeline: TaskTimeline = {
    ...baseTimeline(),
    items: [
      planDoc,
      sessionTimelineItem({
        id: "parent-session",
        createdAt: "2026-05-29T00:01:00.000Z",
      }),
      namelessChild({}),
      namelessChild({
        id: "child-2",
        origin: "spawned",
        subagentType: null,
        transcriptPath: "/tmp/NmfFfDhFZt.jsonl",
        agentId: null,
      }),
    ],
  };

  render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  fireEvent.click(sessionToggle());

  // The origin/type leads the row as its title…
  expect(screen.getByText("Explore")).toBeInTheDocument();
  expect(screen.getByText("Spawned session")).toBeInTheDocument();
  // …and the redundant origin-badge pill is gone, since the title now says it.
  expect(screen.queryByText("↳ Explore")).not.toBeInTheDocument();
  expect(screen.queryByText("↳ spawned session")).not.toBeInTheDocument();
});

test("fan-out header sums tokens across ALL children, including spawned ones", () => {
  const timeline: TaskTimeline = {
    ...baseTimeline(),
    items: [
      planDoc,
      sessionTimelineItem({
        id: "parent-session",
        createdAt: "2026-05-29T00:01:00.000Z",
      }),
      sessionTimelineItem({
        id: "subagent-session",
        createdAt: "2026-05-29T00:02:00.000Z",
        parentSessionId: "parent-session",
        origin: "subagent",
        subagentType: "researcher",
        tokenTotals: { inputTokens: 100_000, outputTokens: 0 },
      }),
      sessionTimelineItem({
        id: "spawned-session",
        createdAt: "2026-05-29T00:03:00.000Z",
        parentSessionId: "parent-session",
        origin: "spawned",
        tokenTotals: { inputTokens: 312_000, outputTokens: 0 },
      }),
    ],
  };

  render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  // Count reflects subagents only (1, not 2) while the token total folds in the
  // spawned child's 312K — so the header stays right once spawned attribution
  // lands. 100K + 312K = 412.0K.
  fireEvent.click(sessionToggle());
  expect(screen.getByText(/1 subagent used 412K/)).toBeInTheDocument();
});

test("fan-out header pluralises the subagent count", () => {
  const timeline: TaskTimeline = {
    ...baseTimeline(),
    items: [
      planDoc,
      sessionTimelineItem({
        id: "parent-session",
        createdAt: "2026-05-29T00:01:00.000Z",
      }),
      sessionTimelineItem({
        id: "sub-a",
        createdAt: "2026-05-29T00:02:00.000Z",
        parentSessionId: "parent-session",
        origin: "subagent",
        subagentType: "researcher",
        tokenTotals: { inputTokens: 1_000, outputTokens: 0 },
      }),
      sessionTimelineItem({
        id: "sub-b",
        createdAt: "2026-05-29T00:03:00.000Z",
        parentSessionId: "parent-session",
        origin: "subagent",
        subagentType: "writer",
        tokenTotals: { inputTokens: 1_000, outputTokens: 0 },
      }),
    ],
  };

  render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  fireEvent.click(sessionToggle());
  expect(screen.getByText(/2 subagents used 2K/)).toBeInTheDocument();
});

test("fan-out header falls back to session count when there are no subagents", () => {
  const timeline: TaskTimeline = {
    ...baseTimeline(),
    items: [
      planDoc,
      sessionTimelineItem({
        id: "parent-session",
        createdAt: "2026-05-29T00:01:00.000Z",
      }),
      sessionTimelineItem({
        id: "spawned-a",
        createdAt: "2026-05-29T00:02:00.000Z",
        parentSessionId: "parent-session",
        origin: "spawned",
        tokenTotals: { inputTokens: 5_000, outputTokens: 0 },
      }),
      sessionTimelineItem({
        id: "spawned-b",
        createdAt: "2026-05-29T00:03:00.000Z",
        parentSessionId: "parent-session",
        origin: "spawned",
        tokenTotals: { inputTokens: 5_000, outputTokens: 0 },
      }),
    ],
  };

  render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  // No subagents → the count segment falls back to the total session count, and
  // the token total still sums every child (5K + 5K = 10.0K).
  fireEvent.click(sessionToggle());
  expect(screen.getByText(/2 sessions used 10K/)).toBeInTheDocument();
});

test("TaskTimelineView header shows breadcrumb with task slug, not raw title", () => {
  const timeline = baseTimeline();
  const html = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );
  // The breadcrumb context crumb should be the slug
  expect(html).toContain("usable-v1");
});

test("TaskTimelineView header shows Last active timestamp", () => {
  const now = new Date("2026-05-29T00:10:00.000Z");
  const timeline = baseTimeline();
  const html = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} now={now} />
    </MemoryRouter>,
  );
  expect(html).toContain("Last active");
  // lastActivityAt is "2026-05-29T00:00:00.000Z", now is 10m later
  expect(html).toContain("10m ago");
});

test("TaskTimelineView puts the last activity time on the title and keeps the branch with the state, not the project", () => {
  render(
    <MemoryRouter>
      <TaskTimelineView
        timeline={{
          ...baseTimeline(),
          lastWorkedOn: { branch: "feature-checkout" },
        }}
      />
    </MemoryRouter>,
  );
  expect(screen.getByRole("heading", { level: 1 })).toHaveAttribute(
    "title",
    expect.stringContaining("Last active"),
  );
  const branch = screen.getByRole("button", {
    name: "Copy branch feature-checkout",
  });
  expect(
    screen.getAllByRole("link", { name: "trace-v2" }).at(-1),
  ).toHaveAttribute("href", "/tasks?project=trace-v2");
  expect(screen.getByTestId("state-card")).toContainElement(branch);
});

test("TaskTimelineView header shows Re-enter button with prompt as title", () => {
  const timeline = baseTimeline();
  const html = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );
  expect(html).toContain("Re-enter");
  // The full prompt is available on the button for accessibility/hover
  expect(html).toContain(
    'title="Re-enter the eqnx task &quot;usable v1&quot; (usable-v1)"',
  );
});

test("TaskTimelineView header keeps Export and Archive behind the more-actions menu", () => {
  const timeline = baseTimeline();
  const html = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} onArchive={() => {}} />
    </MemoryRouter>,
  );
  expect(html).toContain("Re-enter");
  expect(html).toContain('aria-label="More actions"');
  expect(html).not.toContain(">Export<");
  expect(html).not.toContain("Include transcripts");
  expect(html).not.toContain('aria-label="Archive task"');
});

test("TaskTimelineView more-actions menu exposes concise export choices and Archive", async () => {
  const user = userEvent.setup();
  const timeline = baseTimeline({ archivedAt: null });
  render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} onArchive={() => {}} />
    </MemoryRouter>,
  );

  await user.click(screen.getByRole("button", { name: "More actions" }));

  expect(
    await screen.findByRole("button", { name: "Export task" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: /^Export with transcripts$/ }),
  ).toBeInTheDocument();
  expect(
    screen.getByText("Includes unredacted session logs"),
  ).toBeInTheDocument();
  expect(screen.queryByText(/machine identifiers/)).not.toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Archive task" }),
  ).toBeInTheDocument();
});

test("TaskTimelineView more-actions menu shows Unarchive for an archived task", async () => {
  const user = userEvent.setup();
  const timeline = baseTimeline({ archivedAt: "2026-06-01T00:00:00.000Z" });
  render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} onUnarchive={() => {}} />
    </MemoryRouter>,
  );

  await user.click(screen.getByRole("button", { name: "More actions" }));
  expect(
    await screen.findByRole("button", { name: "Unarchive task" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Archive task" }),
  ).not.toBeInTheDocument();
});

test("TaskTimelineView Archive menu item calls onArchive handler on click", async () => {
  const user = userEvent.setup();
  const onArchive = vi.fn().mockResolvedValue(undefined);
  const timeline = baseTimeline({ archivedAt: null });
  render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} onArchive={onArchive} />
    </MemoryRouter>,
  );
  await user.click(screen.getByRole("button", { name: "More actions" }));
  await user.click(await screen.findByRole("button", { name: "Archive task" }));
  await waitFor(() => expect(onArchive).toHaveBeenCalledTimes(1));
});

test("TaskTimelineView offers archiving a task that looks done, acting only on click", async () => {
  const user = userEvent.setup();
  const onArchive = vi.fn().mockResolvedValue(undefined);
  const onDismiss = vi.fn().mockResolvedValue(undefined);
  const timeline = { ...baseTimeline(), archiveSuggested: true as const };
  render(
    <MemoryRouter>
      <TaskTimelineView
        timeline={timeline}
        onArchive={onArchive}
        onDismissArchiveSuggestion={onDismiss}
      />
    </MemoryRouter>,
  );

  const suggestion = screen.getByTestId("archive-suggestion");
  expect(suggestion).toHaveTextContent("Looks done");
  expect(onArchive).not.toHaveBeenCalled();

  await user.click(
    within(suggestion).getByRole("button", {
      name: "Archive task (looks done)",
    }),
  );
  await waitFor(() => expect(onArchive).toHaveBeenCalledTimes(1));
  expect(onDismiss).not.toHaveBeenCalled();
});

test("TaskTimelineView dismisses the archive suggestion without archiving", async () => {
  const user = userEvent.setup();
  const onArchive = vi.fn();
  const onDismiss = vi.fn().mockResolvedValue(undefined);
  const timeline = { ...baseTimeline(), archiveSuggested: true as const };
  render(
    <MemoryRouter>
      <TaskTimelineView
        timeline={timeline}
        onArchive={onArchive}
        onDismissArchiveSuggestion={onDismiss}
      />
    </MemoryRouter>,
  );

  await user.click(
    screen.getByRole("button", { name: "Dismiss archive suggestion" }),
  );
  await waitFor(() => expect(onDismiss).toHaveBeenCalledTimes(1));
  expect(onArchive).not.toHaveBeenCalled();
});

test("TaskTimelineView shows no archive suggestion without the flag or once archived", () => {
  const plain = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView timeline={baseTimeline()} onArchive={() => {}} />
    </MemoryRouter>,
  );
  expect(plain).not.toContain("archive-suggestion");

  const archived = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView
        timeline={{
          ...baseTimeline({ archivedAt: "2026-06-01T00:00:00.000Z" }),
          archiveSuggested: true,
        }}
        onArchive={() => {}}
        onUnarchive={() => {}}
      />
    </MemoryRouter>,
  );
  expect(archived).not.toContain("archive-suggestion");
});

test("TaskTimelineView Unarchive menu item calls onUnarchive handler on click", async () => {
  const user = userEvent.setup();
  const onUnarchive = vi.fn().mockResolvedValue(undefined);
  const timeline = baseTimeline({ archivedAt: "2026-06-01T00:00:00.000Z" });
  render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} onUnarchive={onUnarchive} />
    </MemoryRouter>,
  );
  await user.click(screen.getByRole("button", { name: "More actions" }));
  await user.click(
    await screen.findByRole("button", { name: "Unarchive task" }),
  );
  await waitFor(() => expect(onUnarchive).toHaveBeenCalledTimes(1));
});

test("TaskTimelineView Re-enter button copies re-enter prompt to clipboard on click", async () => {
  const timeline = baseTimeline();
  render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByLabelText("Copy re-enter prompt"));
  await waitFor(() =>
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      'Re-enter the eqnx task "usable v1" (usable-v1)',
    ),
  );
});

// LeftOffPanel tests

test("LeftOffPanel renders all sections when full state is present", () => {
  const state: ParsedStateMd = {
    summary: "Working on the checkout redesign",
    decisions: ["Use React Query for data fetching", "Skip caching layer"],
    currentState: ["Auth flow is done", "Payment step is blocked"],
    nextStep: "Wire up the Stripe webhook handler",
    openQuestions: ["Do we support PayPal?"],
  };

  const html = renderToStaticMarkup(<LeftOffPanel state={state} />);

  expect(html).toContain("Current state");
  expect(html).toContain("Working on the checkout redesign");
  expect(html).toContain("Auth flow is done");
  expect(html).toContain("Payment step is blocked");
  expect(html).toContain("Wire up the Stripe webhook handler");
  expect(html).toContain("Do we support PayPal?");
  // currentState renders as a muted paragraph (no header), so its content is
  // asserted above; the remaining sections still carry headers.
  expect(html).toContain("Decisions made");
  expect(html).toContain(">Next<");
  expect(html).toContain("Open questions");
});

test("LeftOffPanel keeps decisions behind their count until asked", async () => {
  render(
    <LeftOffPanel
      state={{
        summary: "Checkout",
        decisions: ["Use React Query", "Skip the caching layer"],
        currentState: [],
        nextStep: undefined,
        openQuestions: ["Do we support PayPal?"],
      }}
    />,
  );
  // Questions wait on the reader, so they show even without a next step.
  expect(screen.getByText("Do we support PayPal?")).toBeInTheDocument();
  expect(screen.queryByText("Use React Query")).not.toBeInTheDocument();

  const toggle = screen.getByRole("button", { name: /Decisions made\s*2/ });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("Use React Query")).toBeInTheDocument();
  expect(screen.getByText("Skip the caching layer")).toBeInTheDocument();

  fireEvent.click(toggle);
  await waitFor(() =>
    expect(screen.queryByText("Use React Query")).not.toBeInTheDocument(),
  );
});

test("LeftOffPanel omits headers for missing sections (partial state)", () => {
  const state: ParsedStateMd = {
    summary: "Auth migration in progress",
    decisions: [],
    currentState: ["JWT tokens implemented"],
    nextStep: undefined,
    openQuestions: [],
  };

  const html = renderToStaticMarkup(<LeftOffPanel state={state} />);

  expect(html).toContain("Current state");
  expect(html).toContain("Auth migration in progress");
  expect(html).toContain("JWT tokens implemented");
  // Sections with no content should not render their headers
  expect(html).not.toContain("Decisions");
  expect(html).not.toContain(">Next<");
  expect(html).not.toContain("Open questions");
});

test("LeftOffPanel renders save-state prompt when state is absent", () => {
  const html = renderToStaticMarkup(<LeftOffPanel state={undefined} />);

  expect(html).toContain("No state yet");
  // No section headers when there's no state
  expect(html).toContain("Current state");
  expect(html).not.toContain("Decisions");
});

test("LeftOffPanel shows the stale badge when docs changed since the state was saved", () => {
  const state: ParsedStateMd = {
    summary: "Working on the checkout redesign",
    decisions: [],
    currentState: [],
    nextStep: undefined,
    openQuestions: [],
  };

  const html = renderToStaticMarkup(<LeftOffPanel state={state} stale />);

  expect(html).toContain("Docs changed");
});

test("LeftOffPanel hides the stale badge when the state is fresh", () => {
  const state: ParsedStateMd = {
    summary: "Working on the checkout redesign",
    decisions: [],
    currentState: [],
    nextStep: undefined,
    openQuestions: [],
  };

  const html = renderToStaticMarkup(
    <LeftOffPanel state={state} stale={false} />,
  );

  expect(html).not.toContain("Docs changed");
});

test("LeftOffPanel renders HTML fragments without escaping inline markup", () => {
  const state: ParsedStateMd = {
    decisions: [],
    currentState: [],
    openQuestions: [],
    summary: "Working on <strong>auth</strong>",
    nextStep: "Fix <code>login()</code>",
  };

  const html = renderToStaticMarkup(<LeftOffPanel state={state} />);

  // The pre-rendered HTML fragments must not be double-escaped
  expect(html).toContain("<strong>auth</strong>");
  expect(html).toContain("<code>login()</code>");
});

test("TaskTimelineView renders LeftOffPanel with state when timeline has state", () => {
  const state: ParsedStateMd = {
    summary: "Working on billing integration",
    decisions: ["Use Stripe"],
    currentState: [],
    openQuestions: [],
  };
  const timeline: TaskTimeline = {
    ...baseTimeline(),
    state,
  };

  const html = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  expect(html).toContain("Current state");
  expect(html).toContain("Working on billing integration");
});

test("TaskTimelineView renders save-state prompt when timeline has no state", () => {
  const timeline = baseTimeline();

  const html = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  expect(html).toContain("No state yet");
});

test("TaskTimelineView surfaces stateStale as the panel's stale badge", () => {
  const state: ParsedStateMd = {
    summary: "Working on billing integration",
    decisions: [],
    currentState: [],
    openQuestions: [],
  };
  const timeline: TaskTimeline = {
    ...baseTimeline(),
    state,
    stateStale: true,
  };

  const html = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  expect(html).toContain("Docs changed");
});

test("TaskTimelineView renders state recency, exact timestamp, and historical Git labels", () => {
  const timeline: TaskTimeline = {
    ...baseTimeline(),
    state: {
      summary: "Ready for release",
      decisions: [],
      currentState: ["The final checks are complete."],
      nextStep: "Ship the release notes.",
      openQuestions: [],
    },
    stateUpdatedAt: "2026-06-03T11:57:00.000Z",
    lastWorkedOn: {
      branch: "feature-checkout",
      worktree: "checkout-ui",
    },
  };

  const html = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView
        timeline={timeline}
        now={new Date("2026-06-03T12:00:00.000Z")}
      />
    </MemoryRouter>,
  );

  expect(html).toContain('data-testid="state-card"');
  expect(html).toContain('data-testid="state-context"');
  expect(html).toContain('data-testid="state-next-step"');
  expect(html).toContain('dateTime="2026-06-03T11:57:00.000Z"');
  // Labelled, so the corner timestamp cannot be read as general task activity.
  expect(html).toContain("Written");
  expect(html).toContain("Copy branch feature-checkout");
  expect(html).toContain("feature-checkout");
  expect(html).toContain("checkout-ui");
  expect(html).toContain('data-testid="last-work-context"');
});

test("LeftOffPanel gives the exact and relative time the state was written on hover", async () => {
  render(
    <LeftOffPanel
      state={{
        summary: "Ready for release",
        decisions: [],
        currentState: [],
        openQuestions: [],
      }}
      updatedAt="2026-06-03T11:57:00.000Z"
      now={new Date("2026-06-03T12:00:00.000Z")}
    />,
  );
  await userEvent.hover(screen.getByTestId("state-recency"));
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    /Jun 3, 2026.*3m ago/,
  );
});

test("TaskTimelineView offers a task-specific state prompt for a new task", async () => {
  render(
    <MemoryRouter>
      <TaskTimelineView timeline={baseTimeline()} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Copy state prompt" }));
  await waitFor(() =>
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      expect.stringContaining('eqnx task "usable v1" (usable-v1)'),
    ),
  );
});

test("LeftOffPanel keeps a stale notice when the fingerprint changed without a newer doc", () => {
  render(
    <LeftOffPanel
      state={{
        summary: "Ready",
        decisions: [],
        currentState: [],
        openQuestions: [],
      }}
      stale
      updatedAt="2026-06-03T11:57:00.000Z"
    />,
  );
  expect(
    within(screen.getByTestId("state-context")).getByRole("status"),
  ).toHaveTextContent("Docs changed since snapshot");
});

test("TaskTimelineView counts only newer documents beside Docs and puts authorship under the state", () => {
  const timeline = timelineWithDoc("/work/docs/plan.md");
  const item = timeline.items[0]!;
  if (item.type !== "doc") throw new Error("Expected document");
  item.modifiedAt = "2026-06-04T11:57:00.000Z";
  timeline.stateUpdatedAt = "2026-06-03T11:57:00.000Z";
  timeline.state = {
    summary: "Ready",
    decisions: [],
    currentState: [],
    openQuestions: [],
    nextStep: "Ship it.",
  };
  timeline.stateAuthor = { tool: "claude", model: "claude-opus-4-7" };
  render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );
  const footer = screen.getByTestId("state-context");
  expect(screen.getByTestId("docs-newer-note")).toHaveTextContent(
    "1 newer than the state",
  );
  expect(screen.getByText("Newer than state")).toBeInTheDocument();
  expect(footer).toHaveTextContent("Written Jun 3 by Opus 4.7");
  expect(
    screen.getByTestId("state-next-step").parentElement,
  ).not.toContainElement(footer);
});

test("LeftOffPanel names the tool and model that last wrote the state prose", () => {
  const { getByTestId } = render(
    <LeftOffPanel
      state={{
        summary: "Ready for release",
        decisions: [],
        currentState: [],
        openQuestions: [],
      }}
      stateAuthor={{ tool: "codex", model: "gpt-5.6-terra" }}
    />,
  );

  const author = getByTestId("state-author");
  expect(author).toHaveAttribute(
    "aria-label",
    "Last written by Codex · GPT-5.6 Terra",
  );
  expect(author.textContent).toContain("GPT-5.6 Terra");
  expect(getByTestId("state-context")).toContainElement(author);
});

test("LeftOffPanel omits the model when the author session recorded none", () => {
  const { getByTestId } = render(
    <LeftOffPanel
      state={{
        summary: "Ready for release",
        decisions: [],
        currentState: [],
        openQuestions: [],
      }}
      stateAuthor={{ tool: "cursor" }}
    />,
  );

  expect(getByTestId("state-author")).toHaveAttribute(
    "aria-label",
    "Last written by Cursor",
  );
  expect(getByTestId("state-author").textContent).not.toContain("·");
});

test("LeftOffPanel shows the context column for authorship alone", () => {
  const { getByTestId, queryByTestId } = render(
    <LeftOffPanel
      state={{
        summary: "Ready for release",
        decisions: [],
        currentState: [],
        nextStep: "Ship the release notes.",
        openQuestions: [],
      }}
      stateAuthor={{ tool: "claude", model: "claude-opus-5" }}
    />,
  );

  expect(getByTestId("state-context")).toContainElement(
    getByTestId("state-author"),
  );
  expect(queryByTestId("last-work-context")).toBeNull();
});

test("TaskTimelineView copies the last-worked branch", async () => {
  render(
    <MemoryRouter>
      <TaskTimelineView
        timeline={{
          ...baseTimeline(),
          lastWorkedOn: { branch: "feature-checkout" },
        }}
      />
    </MemoryRouter>,
  );

  fireEvent.click(
    screen.getByRole("button", { name: "Copy branch feature-checkout" }),
  );

  await waitFor(() => {
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      "feature-checkout",
    );
  });
  expect(
    screen.getByRole("button", { name: "Copied branch feature-checkout" }),
  ).toHaveTextContent("feature-checkout");
});

function taskWithSessions(count: number) {
  const timeline = timelineWithDoc("/work/docs/plan.md");
  for (let i = 1; i <= count; i++)
    timeline.items.push(
      sessionTimelineItem({
        id: `session-${i}`,
        createdAt: `2026-05-29T0${i}:00:00.000Z`,
      }),
    );
  return timeline;
}

test("Sessions show the latest four and expand in place", () => {
  render(
    <MemoryRouter>
      <TaskTimelineView timeline={taskWithSessions(6)} />
    </MemoryRouter>,
  );
  const rows = () => screen.getAllByTestId("timeline-session-row");
  expect(rows()).toHaveLength(4);
  expect(rows()[0]).toHaveTextContent("session-6");
  const all = screen.getByRole("button", { name: "All 6" });
  expect(all).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(all);
  expect(rows()).toHaveLength(6);
  fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
  expect(rows()).toHaveLength(4);
});

test("Short tasks list everything without an All button", () => {
  render(
    <MemoryRouter>
      <TaskTimelineView timeline={taskWithSessions(4)} />
    </MemoryRouter>,
  );
  expect(screen.getAllByTestId("timeline-session-row")).toHaveLength(4);
  expect(
    screen.getByRole("button", { name: "View plan.md" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^All/ })).toBeNull();
});

test("Session tokens include child spend while the opened split covers only the parent", () => {
  const timeline = taskWithSessions(4);
  timeline.items.push(
    sessionTimelineItem({
      id: "agent",
      origin: "subagent",
      parentSessionId: "session-4",
      createdAt: "2026-05-29T04:30:00.000Z",
      tokenTotals: { inputTokens: 7, outputTokens: 1 },
    }),
  );
  render(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );
  const rows = screen.getAllByTestId("timeline-session-row");
  expect(rows).toHaveLength(4);
  expect(within(rows[0]!).getByTestId("session-tokens")).toHaveTextContent(
    "10",
  );
  fireEvent.click(sessionToggle());
  expect(rows[0]).toHaveTextContent("1 in · 1 out");
  expect(rows[0]).toHaveTextContent("1 subagent used 8");
});

test("TaskTimelineView breadcrumb links the project name to the filtered home view", () => {
  const html = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView timeline={baseTimeline()} />
    </MemoryRouter>,
  );
  expect(html).toContain(
    `href="/tasks?project=${encodeURIComponent("trace-v2")}"`,
  );
  expect(html).not.toContain("project-trace-v2");
});

// doc viewer Sheet

function timelineWithDoc(docPath: string): TaskTimeline {
  return {
    ...baseTimeline(),
    items: [
      {
        type: "doc",
        createdAt: "2026-05-29T00:01:00.000Z",
        doc: {
          taskId: "task-1",
          path: docPath,
          createdAt: "2026-05-29T00:01:00.000Z",
        },
        sizeBytes: 120,
      },
    ],
  };
}

function renderTimelineWithProvider(timeline: TaskTimeline) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <TaskTimelineView timeline={timeline} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

test("clicking a doc opens the viewer and rendered content appears", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(
      async () =>
        new Response("<h1>Plan</h1>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
    ),
  );

  renderTimelineWithProvider(timelineWithDoc("/work/docs/plan.md"));

  fireEvent.click(screen.getByRole("button", { name: "View plan.md" }));

  expect(
    await screen.findByRole("heading", { name: "Plan" }),
  ).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith(
    `/api/tasks/usable-v1/docs?path=${encodeURIComponent("/work/docs/plan.md")}`,
  );
});

test("clicking a non-markdown doc shows a contained raw-text fallback in the viewer", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(
      async () =>
        new Response('{"a":1}', {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    ),
  );

  renderTimelineWithProvider(timelineWithDoc("/work/docs/data.json"));

  fireEvent.click(screen.getByRole("button", { name: "View data.json" }));

  expect(await screen.findByText("Raw contents")).toBeInTheDocument();
  expect(screen.getByText('{"a":1}')).toBeInTheDocument();
});

test("copying a doc's path does not open the viewer", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(
      async () =>
        new Response("<h1>Plan</h1>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
    ),
  );

  renderTimelineWithProvider(timelineWithDoc("/work/docs/plan.md"));

  fireEvent.click(
    screen.getByRole("button", { name: "Copy /work/docs/plan.md" }),
  );

  expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
    "/work/docs/plan.md",
  );
  expect(
    screen.queryByRole("heading", { name: "Plan" }),
  ).not.toBeInTheDocument();
});

test("closing the doc returns focus to the timeline row", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(
      async () =>
        new Response("<h1>Plan</h1>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
    ),
  );

  renderTimelineWithProvider(timelineWithDoc("/work/docs/plan.md"));

  fireEvent.click(screen.getByRole("button", { name: "View plan.md" }));
  await screen.findByRole("heading", { name: "Plan" });

  fireEvent.click(screen.getByRole("button", { name: "Back to task" }));

  await waitFor(() =>
    expect(screen.getByRole("button", { name: "View plan.md" })).toHaveFocus(),
  );
});

// TaskPage hook-level integration tests

function makeQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function renderTaskPage(slug: string, queryClient: QueryClient) {
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/tasks/${slug}`]}>
        <Routes>
          <Route path="/tasks/:id" element={<TaskPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function renderRoutedTaskPage(
  initialEntry: string,
  queryClient: QueryClient = makeQueryClient(),
) {
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/task/:id" element={<TaskPage />} />
          <Route path="/task/:id/docs/*" element={<TaskPage />} />
          <Route path="*" element={<p>Task not found.</p>} />
        </Routes>
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location-path">{location.pathname}</div>;
}

function makeTimeline(
  slug: string,
  archivedAt: string | null = null,
): TaskTimeline {
  return {
    task: {
      id: "task-abc",
      slug,
      title: "My task",
      projectRoot: "/work/proj",
      projectId: "project-proj",
      projectSlug: "proj",
      createdAt: "2026-06-01T00:00:00.000Z",
      archivedAt,
      pinnedAt: null,
    },
    items: [],
    lastActivityAt: "2026-06-01T00:00:00.000Z",
    tokenTotals: {
      inputTokens: 0,
      outputTokens: 0,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
      totalTokens: 0,
    },
  };
}

describe("TaskPage", () => {
  test("renders a pulsing skeleton once a slow task query outlasts the delay, not a bare Loading string", async () => {
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => {})));

    const { container } = render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter initialEntries={["/tasks/my-task"]}>
          <Routes>
            <Route path="/tasks/:id" element={<TaskPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    // The skeleton is deferred past the delay so a fast load never flashes it.
    await waitFor(() => {
      expect(
        container.querySelectorAll(".task-detail-skeleton").length,
      ).toBeGreaterThan(0);
    });
    expect(screen.queryByText("Loading...")).not.toBeInTheDocument();
  });

  test("skeleton is replaced by the real timeline once the task query resolves", async () => {
    const timeline = makeTimeline("my-task");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve(timeline),
      }),
    );

    const { container } = render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter initialEntries={["/tasks/my-task"]}>
          <Routes>
            <Route path="/tasks/:id" element={<TaskPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await screen.findByText("My task");
    await waitFor(() => {
      expect(container.querySelectorAll(".task-detail-skeleton").length).toBe(
        0,
      );
    });
  });

  test("moving to a task that is slow to load shows what the list knew of it", async () => {
    const known = {
      ...makeTimeline("slow-task").task,
      title: "Slow task",
      nextStep: "Finish the slow part",
    } as TaskSummary;
    const first = makeTimeline("my-task");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) =>
        String(url).includes("slow-task")
          ? new Promise(() => {})
          : Promise.resolve(
              new Response(JSON.stringify(first), { status: 200 }),
            ),
      ),
    );
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter initialEntries={["/task/my-task"]}>
          <Link to="/task/slow-task">Switch</Link>
          <Routes>
            <Route path="/task/:id" element={<TaskPage known={known} />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByRole("heading", { name: "My task" });

    fireEvent.click(screen.getByText("Switch"));
    expect(screen.getByText("Slow task")).toBeInTheDocument();
    expect(screen.getByText("Finish the slow part")).toBeInTheDocument();
    expect(screen.queryByText("My task")).not.toBeInTheDocument();
  });

  test("carries the same global account control as the task list", async () => {
    phone = true;
    const timeline = makeTimeline("my-task");
    vi.stubGlobal(
      "fetch",
      routedFetch([
        [
          (url) => url.includes("/timeline"),
          () => ({
            ok: true,
            status: 200,
            json: () => Promise.resolve(timeline),
          }),
        ],
        [
          (url) => url.includes("/api/sync/status"),
          () =>
            new Response(
              JSON.stringify({
                state: "failed",
                lastError: "server returned 500",
                autoSync: true,
              }),
              { status: 200, headers: { "content-type": "application/json" } },
            ),
        ],
      ]),
    );

    renderTaskPage("my-task", makeQueryClient());

    expect(
      await screen.findByRole("button", { name: "Account — sync failed" }),
    ).toBeInTheDocument();
  });

  test("renders the timeline title when fetch succeeds", async () => {
    const timeline = makeTimeline("my-task");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve(timeline),
      }),
    );

    renderTaskPage("my-task", makeQueryClient());

    expect(await screen.findByText("My task")).toBeInTheDocument();
  });

  test("direct-loading a doc route opens the viewer on that doc", async () => {
    const timeline = {
      ...makeTimeline("my-task"),
      items: [
        {
          type: "doc" as const,
          createdAt: "2026-06-01T00:01:00.000Z",
          doc: {
            taskId: "task-abc",
            path: "/work/docs/plan.md",
            createdAt: "2026-06-01T00:01:00.000Z",
          },
          sizeBytes: 120,
        },
      ],
    };
    const fetchMock = routedFetch([
      [
        (url) => url.includes("/timeline"),
        () => ({
          ok: true,
          status: 200,
          json: () => Promise.resolve(timeline),
        }),
      ],
      [
        (url) => url.includes("/docs?"),
        () =>
          new Response("<h1>Plan</h1>", {
            status: 200,
            headers: { "content-type": "text/html" },
          }),
      ],
    ]);
    vi.stubGlobal("fetch", fetchMock);

    renderRoutedTaskPage(
      `/task/my-task/docs/${encodeURIComponent("/work/docs/plan.md")}`,
    );

    expect(
      await screen.findByRole("button", { name: "Back to task" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "Plan" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Task not found.")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/tasks/my-task/timeline");
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/tasks/my-task/docs?path=${encodeURIComponent("/work/docs/plan.md")}`,
    );
  });

  test("clicking a timeline doc row navigates to the doc route and closing returns to the task route", async () => {
    const timeline = {
      ...makeTimeline("my-task"),
      items: [
        {
          type: "doc" as const,
          createdAt: "2026-06-01T00:01:00.000Z",
          doc: {
            taskId: "task-abc",
            path: "/work/docs/plan.md",
            createdAt: "2026-06-01T00:01:00.000Z",
          },
          sizeBytes: 120,
        },
      ],
    };
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: () => Promise.resolve(timeline),
        })
        .mockImplementation(
          async () =>
            new Response("<h1>Plan</h1>", {
              status: 200,
              headers: { "content-type": "text/html" },
            }),
        ),
    );

    renderRoutedTaskPage("/task/my-task");
    await screen.findByText("My task");

    fireEvent.click(screen.getByRole("button", { name: "View plan.md" }));

    expect(screen.getByTestId("location-path")).toHaveTextContent(
      `/task/my-task/docs/${encodeURIComponent("/work/docs/plan.md")}`,
    );
    expect(
      await screen.findByRole("heading", { name: "Plan" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Task not found.")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Back to task" }));

    await waitFor(() => {
      expect(
        screen.queryByRole("heading", { name: "Plan" }),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("location-path")).toHaveTextContent(
      "/task/my-task",
    );
    expect(screen.getByText("My task")).toBeInTheDocument();
    expect(screen.queryByText("Task not found.")).not.toBeInTheDocument();
  });

  test("clicking a same-task markdown link inside the viewer navigates to that doc route", async () => {
    const planPath = "/work/docs/plan.md";
    const nextPath = "/work/docs/notes/next.md";
    const timeline = {
      ...makeTimeline("my-task"),
      items: [
        {
          type: "doc" as const,
          createdAt: "2026-06-01T00:01:00.000Z",
          doc: {
            taskId: "task-abc",
            path: planPath,
            createdAt: "2026-06-01T00:01:00.000Z",
          },
          sizeBytes: null,
        },
        {
          type: "doc" as const,
          createdAt: "2026-06-01T00:02:00.000Z",
          doc: {
            taskId: "task-abc",
            path: nextPath,
            createdAt: "2026-06-01T00:02:00.000Z",
          },
          sizeBytes: null,
        },
      ],
    };
    const fetchMock = routedFetch([
      [
        (url) => url.includes("/timeline"),
        () => ({
          ok: true,
          status: 200,
          json: () => Promise.resolve(timeline),
        }),
      ],
      [
        (url) => url.includes(encodeURIComponent(nextPath)),
        () =>
          new Response("<h1>Next</h1>", {
            status: 200,
            headers: { "content-type": "text/html" },
          }),
      ],
      [
        (url) => url.includes("/docs?"),
        () =>
          new Response('<p><a href="notes/next.md">Next doc</a></p>', {
            status: 200,
            headers: { "content-type": "text/html" },
          }),
      ],
    ]);
    vi.stubGlobal("fetch", fetchMock);

    renderRoutedTaskPage(`/task/my-task/docs/${encodeURIComponent(planPath)}`);
    await screen.findByText("Next doc");

    fireEvent.click(screen.getByRole("link", { name: "Next doc" }));

    expect(screen.getByTestId("location-path")).toHaveTextContent(
      `/task/my-task/docs/${encodeURIComponent(nextPath)}`,
    );
    expect(
      await screen.findByRole("heading", { name: "Next" }),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/tasks/my-task/docs?path=${encodeURIComponent(nextPath)}`,
    );
  });

  test("clicking a same-task markdown link in state content opens the doc route", async () => {
    const planPath = "/work/docs/plan.md";
    const timeline = {
      ...makeTimeline("my-task"),
      state: {
        summary: undefined,
        decisions: [],
        currentState: [`<p>Continue from <a href="plan.md">the plan</a>.</p>`],
        nextStep: undefined,
        openQuestions: [],
      },
      items: [
        {
          type: "doc" as const,
          createdAt: "2026-06-01T00:01:00.000Z",
          doc: {
            taskId: "task-abc",
            path: planPath,
            createdAt: "2026-06-01T00:01:00.000Z",
          },
          sizeBytes: null,
        },
      ],
    };
    const fetchMock = routedFetch([
      [
        (url) => url.includes("/timeline"),
        () => ({
          ok: true,
          status: 200,
          json: () => Promise.resolve(timeline),
        }),
      ],
      [
        (url) => url.includes("/docs?"),
        () =>
          new Response("<h1>Plan</h1>", {
            status: 200,
            headers: { "content-type": "text/html" },
          }),
      ],
    ]);
    vi.stubGlobal("fetch", fetchMock);

    renderRoutedTaskPage("/task/my-task");
    await screen.findByText("the plan");

    fireEvent.click(screen.getByRole("link", { name: "the plan" }));

    expect(screen.getByTestId("location-path")).toHaveTextContent(
      `/task/my-task/docs/${encodeURIComponent(planPath)}`,
    );
    expect(
      await screen.findByRole("heading", { name: "Plan" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Task not found.")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/tasks/my-task/docs?path=${encodeURIComponent(planPath)}`,
    );
  });

  test("state content leaves unknown, external, and non-markdown links uncaptured", async () => {
    const planPath = "/work/docs/plan.md";
    const timeline = {
      ...makeTimeline("my-task"),
      state: {
        summary: undefined,
        decisions: [],
        currentState: [
          [
            `<a href="missing.md">missing markdown</a>`,
            `<a href="https://example.com/plan.md">external markdown</a>`,
            `<a href="data.json">data file</a>`,
          ].join(" "),
        ],
        nextStep: undefined,
        openQuestions: [],
      },
      items: [
        {
          type: "doc" as const,
          createdAt: "2026-06-01T00:01:00.000Z",
          doc: {
            taskId: "task-abc",
            path: planPath,
            createdAt: "2026-06-01T00:01:00.000Z",
          },
          sizeBytes: null,
        },
      ],
    };
    const fetchMock = routedFetch([
      [
        (url) => url.includes("/timeline"),
        () => ({
          ok: true,
          status: 200,
          json: () => Promise.resolve(timeline),
        }),
      ],
    ]);
    vi.stubGlobal("fetch", fetchMock);

    renderRoutedTaskPage("/task/my-task");
    await screen.findByText("missing markdown");

    fireEvent.click(screen.getByRole("link", { name: "missing markdown" }));
    fireEvent.click(screen.getByRole("link", { name: "external markdown" }));
    fireEvent.click(screen.getByRole("link", { name: "data file" }));

    expect(screen.getByTestId("location-path")).toHaveTextContent(
      "/task/my-task",
    );
    expect(screen.queryByText("Task not found.")).not.toBeInTheDocument();
    // None of those links may fetch a doc.
    expect(
      fetchMock.mock.calls.filter((call) => String(call[0]).includes("/docs?")),
    ).toHaveLength(0);
  });

  test("renders not-found state on 404", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        json: () => Promise.resolve(null),
      }),
    );

    renderTaskPage("no-such-task", makeQueryClient());

    expect(await screen.findByText("Task not found.")).toBeInTheDocument();
  });

  test.each([false, true])(
    "a timeline that fails to load says so and can be retried (phone: %s)",
    async (onPhone) => {
      phone = onPhone;
      let broken = true;
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockImplementation(() =>
            Promise.resolve(
              broken
                ? new Response("boom", { status: 500 })
                : Response.json(makeTimeline("my-task")),
            ),
          ),
      );
      renderTaskPage("my-task", makeQueryClient());

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Couldn’t load this task.",
      );
      broken = false;
      await userEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(
        await screen.findByRole("heading", { name: "My task" }),
      ).toBeVisible();
      expect(screen.queryByRole("alert")).toBeNull();
    },
  );

  test("a moved doc takes its old address's place, there and back", async () => {
    // As the server does: a doc is only served from where it is.
    const native = "/store/docs/spec.md";
    const inRepo = "/repo/docs/spec.md";
    let doc: Record<string, unknown> = {
      taskId: "task-abc",
      path: native,
      createdAt: "2026-06-01T00:00:00.000Z",
    };
    const missed: string[] = [];
    const reads: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        const { pathname, searchParams } = new URL(url, "http://board.test");
        if (pathname.endsWith("/docs/move")) {
          const { path, to } = JSON.parse(String(init!.body)) as {
            path: string;
            to: string;
          };
          if (path !== doc.path)
            return Promise.resolve(new Response("", { status: 409 }));
          doc =
            to === "repo"
              ? {
                  ...doc,
                  path: inRepo,
                  promoted: {
                    repoPath: "docs/spec.md",
                    pointerPath: `${native}.eqnx-pointer.json`,
                    missing: false,
                  },
                }
              : { ...doc, path: native, promoted: undefined };
          return Promise.resolve(Response.json(doc));
        }
        if (pathname.endsWith("/docs")) {
          const path = searchParams.get("path")!;
          reads.push(path);
          if (path !== doc.path) {
            missed.push(path);
            return Promise.resolve(
              new Response("", { status: path === inRepo ? 400 : 404 }),
            );
          }
          return Promise.resolve(
            new Response("<h1>Specification</h1>", {
              headers: { "content-type": "text/html" },
            }),
          );
        }
        const timeline = makeTimeline("my-task");
        return Promise.resolve(
          Response.json({
            ...timeline,
            task: { ...timeline.task, projectRoot: "/repo" },
            items: [
              {
                type: "doc",
                createdAt: "2026-06-01T00:00:00.000Z",
                doc,
                sizeBytes: 12,
              },
            ],
          }),
        );
      }),
    );
    const client = makeQueryClient();
    const router = createMemoryRouter(
      [
        { path: "/task/:id", element: <TaskPage /> },
        { path: "/task/:id/docs/*", element: <TaskPage /> },
      ],
      {
        initialEntries: [
          "/task/my-task",
          // Opened twice, so replacing one entry isn't enough.
          `/task/my-task/docs/${encodeURIComponent(native)}`,
          `/task/my-task/docs/${encodeURIComponent(native)}`,
        ],
      },
    );
    render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    const move = async (label: string, path: string) => {
      await screen.findByRole("heading", { name: "Specification" });
      await userEvent.click(
        screen.getByRole("button", { name: "Document actions" }),
      );
      await userEvent.click(await screen.findByRole("button", { name: label }));
      await waitFor(() =>
        expect(router.state.location.pathname).toBe(
          `/task/my-task/docs/${encodeURIComponent(path)}`,
        ),
      );
      await waitFor(() => expect(reads.at(-1)).toBe(path));
      expect(
        await screen.findByRole("heading", { name: "Specification" }),
      ).toBeVisible();
    };

    await move("Move to repository", inRepo);
    await waitFor(() =>
      expect(
        client
          .getQueryCache()
          .getAll()
          .some(({ queryKey }) => queryKey.at(-1) === native),
      ).toBe(false),
    );
    await act(() => router.navigate(-1));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(
        `/task/my-task/docs/${encodeURIComponent(inRepo)}`,
      ),
    );
    await move("Move to task storage", native);
    await act(() => router.navigate(1));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(
        `/task/my-task/docs/${encodeURIComponent(native)}`,
      ),
    );
    expect(missed).toEqual([]);

    await act(() => router.navigate(-2));
    expect(router.state.location.pathname).toBe("/task/my-task");
  });

  test("an address from before a doc moved opens it where it is, even after a reload", async () => {
    const native = "/store/docs/spec.md";
    const inRepo = "/repo/docs/spec.md";
    const reads: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) => {
        const { pathname, searchParams } = new URL(url, "http://board.test");
        if (pathname.endsWith("/docs")) {
          reads.push(searchParams.get("path")!);
          return Promise.resolve(
            new Response("<h1>Specification</h1>", {
              headers: { "content-type": "text/html" },
            }),
          );
        }
        return Promise.resolve(
          Response.json({
            ...makeTimeline("my-task"),
            items: [
              {
                type: "doc",
                createdAt: "2026-06-01T00:00:00.000Z",
                doc: {
                  taskId: "task-abc",
                  path: inRepo,
                  createdAt: "2026-06-01T00:00:00.000Z",
                  promoted: {
                    repoPath: "docs/spec.md",
                    pointerPath: `${native}.eqnx-pointer.json`,
                    missing: false,
                  },
                },
                sizeBytes: 12,
              },
            ],
          }),
        );
      }),
    );
    renderRoutedTaskPage(`/task/my-task/docs/${encodeURIComponent(native)}`);
    await screen.findByRole("heading", { name: "Specification" });
    expect(new Set(reads)).toEqual(new Set([inRepo]));
  });

  test("archive button fires POST to archive endpoint and refetches", async () => {
    const timeline = makeTimeline("my-task");
    const archivedTimeline = makeTimeline(
      "my-task",
      "2026-06-01T00:01:00.000Z",
    );

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.resolve(timeline),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            id: "task-abc",
            archivedAt: "2026-06-01T00:01:00.000Z",
          }),
      })
      .mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve(archivedTimeline),
      });

    vi.stubGlobal("fetch", fetchMock);

    renderTaskPage("my-task", makeQueryClient());
    await screen.findByText("My task");

    await userEvent.click(screen.getByRole("button", { name: "More actions" }));
    await userEvent.click(
      await screen.findByRole("button", { name: "Archive task" }),
    );

    await waitFor(() => {
      const archiveCall = fetchMock.mock.calls.find(
        (c) => typeof c[0] === "string" && c[0].includes("/archive"),
      );
      expect(archiveCall).toBeDefined();
      expect(archiveCall?.[1]?.method).toBe("POST");
    });
  });
});

test("TaskTimelineView marks a promoted doc as living in the repo", () => {
  const timeline: TaskTimeline = {
    task: {
      id: "task-1",
      slug: "usable-v1",
      title: "usable v1",
      projectRoot: "/work/trace-v2",
      projectId: "project-trace-v2",
      projectSlug: "trace-v2",
      createdAt: "2026-05-29T00:00:00.000Z",
      archivedAt: null,
      pinnedAt: null,
    },
    items: [
      {
        type: "doc",
        createdAt: "2026-05-29T00:03:00.000Z",
        doc: {
          taskId: "task-1",
          path: "/work/trace-v2/docs/plan.md",
          createdAt: "2026-05-29T00:03:00.000Z",
          promoted: {
            repoPath: "docs/plan.md",
            pointerPath:
              "/trace/tasks/usable-v1/docs/plan.md.eqnx-pointer.json",
            missing: false,
          },
        },
        sizeBytes: 12,
      },
      {
        type: "doc",
        createdAt: "2026-05-29T00:04:00.000Z",
        doc: {
          taskId: "task-1",
          path: "/work/trace-v2/docs/gone.md",
          createdAt: "2026-05-29T00:04:00.000Z",
          promoted: {
            repoPath: "docs/gone.md",
            pointerPath:
              "/trace/tasks/usable-v1/docs/gone.md.eqnx-pointer.json",
            missing: true,
          },
        },
        sizeBytes: null,
      },
      {
        type: "doc",
        createdAt: "2026-05-29T00:05:00.000Z",
        doc: {
          taskId: "task-1",
          path: "/work/trace-v2/.worktrees/other/docs/notes.md",
          createdAt: "2026-05-29T00:05:00.000Z",
          promoted: {
            repoPath: "docs/notes.md",
            pointerPath:
              "/trace/tasks/usable-v1/docs/notes.md.eqnx-pointer.json",
            missing: false,
            otherCheckout: "/work/trace-v2/.worktrees/other",
          },
        },
        sizeBytes: 12,
      },
    ],
    lastActivityAt: "2026-05-29T00:00:00.000Z",
    tokenTotals: {
      inputTokens: 0,
      outputTokens: 0,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
      totalTokens: 0,
    },
  };

  const html = renderToStaticMarkup(
    <MemoryRouter>
      <TaskTimelineView timeline={timeline} />
    </MemoryRouter>,
  );

  expect(html).toContain(
    'title="Stored in the project repository at docs/plan.md"',
  );
  expect(html).toContain(">Repository file<");
  expect(html).toContain(">Not on this machine<");
  expect(html).toContain(
    'title="Read from another checkout at /work/trace-v2/.worktrees/other; read-only here"',
  );
  expect(html).toContain(">Other checkout · read-only here<");
});
