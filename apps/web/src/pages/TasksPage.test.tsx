// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import type { TaskSummary, TokenTotals } from "@trace/core";
import {
  ProjectFilter,
  TaskList,
  TasksPage,
  ViewToggle,
} from "./TasksPage.tsx";
import {
  ARCHIVE_EXIT_MS,
  ARCHIVE_SUCCESS_HOLD_MS,
  TaskRow,
} from "../components/TaskRow.tsx";

let phone = false;
afterEach(() => {
  phone = false;
});

beforeAll(() => {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
    writable: true,
    configurable: true,
  });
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
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  cleanup();
});

function tokens(totalTokens: number): TokenTotals {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cacheCreationInputTokens: 0,
    cacheReadInputTokens: 0,
    totalTokens,
  };
}

function summary(
  overrides: Partial<TaskSummary> & Pick<TaskSummary, "id">,
): TaskSummary {
  return {
    slug: overrides.id,
    title: "Untitled",
    createdAt: "2020-01-01T00:00:00.000Z",
    projectRoot: "/work/trace-v2",
    projectId: "project-trace-v2",
    projectSlug: "trace-v2",
    archivedAt: null,
    pinnedAt: null,
    lastActivityAt: "2020-01-01T00:00:00.000Z",
    tokenTotals: tokens(0),
    agentTools: [],
    hasDocs: false,
    ...overrides,
  };
}

function makeQueryWrapper(initialEntries: string[] = ["/"]) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(MemoryRouter, { initialEntries }, children),
    );
  };
}

describe("TasksPage", () => {
  test("opens the first-run guide for a new board and copies actual setup commands", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json([])),
    );
    render(<TasksPage />, { wrapper: makeQueryWrapper() });

    expect(await screen.findByText("No tasks yet")).toBeVisible();
    expect(screen.getByText(/let's work on the checkout wizard/)).toBeVisible();
    for (const command of [
      "eqnx setup",
      "eqnx setup --tool copilot",
      "eqnx setup --remove",
    ]) {
      fireEvent.click(screen.getByRole("button", { name: `Copy ${command}` }));
      expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith(command);
    }
    expect(screen.queryByText(/not connected$/)).not.toBeInTheDocument();
  });

  test("offers retry instead of setup when the directory request fails", async () => {
    let failed = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === "/api/tasks" && failed
          ? new Response("", { status: 500 })
          : Response.json([]),
      ),
    );
    render(<TasksPage />, { wrapper: makeQueryWrapper() });

    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(screen.queryByText("No tasks yet")).not.toBeInTheDocument();
    failed = false;
    fireEvent.click(retry);
    expect(await screen.findByText("No tasks yet")).toBeVisible();
  });

  test("keeps an empty archive distinct from first run", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json([])),
    );
    render(<TasksPage archived />, {
      wrapper: makeQueryWrapper(["/archived"]),
    });

    expect(await screen.findByText("No tasks in this view.")).toBeVisible();
    expect(screen.queryByText("No tasks yet")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "0 open" })).toHaveAttribute(
      "href",
      "/tasks",
    );
  });

  test("the archived directory only lists archived tasks, with restore actions", async () => {
    const tasks = [
      summary({ id: "active", title: "Active task" }),
      summary({
        id: "done",
        title: "Past task",
        archivedAt: "2020-06-01T00:00:00.000Z",
      }),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        Response.json(url === "/api/tasks" ? tasks : {}),
      ),
    );
    render(<TasksPage archived />, {
      wrapper: makeQueryWrapper(["/archived"]),
    });

    expect(
      await screen.findByRole("button", { name: "Unarchive Past task" }),
    ).toBeVisible();
    expect(screen.queryByText("Active task")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "June 2020" })).toBeVisible();
    expect(screen.getByRole("link", { name: "1 open" })).toHaveAttribute(
      "href",
      "/tasks",
    );
  });

  test("the archive searches Next steps and descriptions", async () => {
    const tasks = [
      summary({
        id: "one",
        title: "First task",
        description: "Original purpose",
        nextStep: "Ship release",
        archivedAt: "2020-06-01T00:00:00.000Z",
      }),
      summary({
        id: "two",
        title: "Second task",
        description: "Draft ideas",
        archivedAt: "2020-06-02T00:00:00.000Z",
      }),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        Response.json(url === "/api/tasks" ? tasks : {}),
      ),
    );
    render(<TasksPage archived />, {
      wrapper: makeQueryWrapper(["/archived"]),
    });

    const search = await screen.findByRole("searchbox", {
      name: "Search archived tasks",
    });
    await screen.findByText("First task");
    fireEvent.change(search, { target: { value: "  RELEASE " } });
    expect(screen.queryByText("Second task")).not.toBeInTheDocument();
    expect(screen.getByText("First task")).toBeInTheDocument();
    fireEvent.change(search, { target: { value: "draft" } });
    expect(screen.getByText("Second task")).toBeInTheDocument();
    expect(screen.queryByText("First task")).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: "no match" } });
    expect(screen.getByText("No tasks in this view.")).toBeVisible();
    expect(screen.queryByText("No tasks yet")).not.toBeInTheDocument();
  });

  test("a pin refreshes the cached task list on success and leaves it intact on failure", async () => {
    const task = summary({ id: "task-1", slug: "cli-work", title: "CLI work" });
    let pinOk = true;
    const fetchMock = vi.fn().mockImplementation(async (input: unknown) => {
      const url = String(input);
      if (url.endsWith("/pin")) {
        return pinOk
          ? new Response(JSON.stringify({ id: task.id, pinnedAt: "now" }), {
              status: 200,
              headers: { "content-type": "application/json" },
            })
          : new Response("Cross-origin API access denied", { status: 403 });
      }
      return new Response(JSON.stringify([task]), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const listCalls = () =>
      fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/api/tasks"))
        .length;
    const pinCalls = () =>
      fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/pin"))
        .length;

    render(<TasksPage />, { wrapper: makeQueryWrapper() });

    const listsBeforeSuccess = listCalls();
    fireEvent.click(
      await screen.findByRole("button", { name: "Pin CLI work" }),
    );
    await waitFor(() =>
      expect(listCalls()).toBeGreaterThan(listsBeforeSuccess),
    );

    pinOk = false;
    const listsBeforeFailure = listCalls();
    fireEvent.click(
      await screen.findByRole("button", { name: "Pin CLI work" }),
    );
    await waitFor(() => expect(pinCalls()).toBe(2));

    expect(listCalls()).toBe(listsBeforeFailure);
    expect(
      await screen.findByRole("button", { name: "Pin CLI work" }),
    ).toBeVisible();
  });

  test("read-only mode keeps task navigation but removes mutation controls", () => {
    const task = summary({
      id: "task-1",
      slug: "cli-work",
      title: "CLI work",
    });

    render(
      <TaskList
        tasks={[task]}
        readOnly
        onArchive={() => undefined}
        onPin={() => undefined}
      />,
      { wrapper: makeQueryWrapper() },
    );

    expect(screen.getByText("CLI work").closest("a")).toHaveAttribute(
      "href",
      "/task/cli-work",
    );
    expect(
      screen.queryByRole("button", { name: "Archive CLI work" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Pin CLI work" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Copy re-enter prompt" }),
    ).toBeVisible();
  });

  test("renders a pulsing row skeleton once a slow tasks query outlasts the delay, not a bare Loading string", async () => {
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => {})));
    const { container } = render(<TasksPage />, {
      wrapper: makeQueryWrapper(),
    });

    // The skeleton is deferred past the delay so a fast load never flashes it.
    await waitFor(() => {
      expect(
        container.querySelectorAll(".task-row-skeleton").length,
      ).toBeGreaterThan(0);
    });
    expect(screen.queryByText("Loading...")).not.toBeInTheDocument();
  });

  test("a fast tasks load reveals rows without flashing a skeleton", async () => {
    const tasks: TaskSummary[] = [
      summary({ id: "task-1", slug: "cli-work", title: "CLI work" }),
    ];
    // A fresh Response per call — the sync-status query and the tasks query each
    // consume their own body (a shared Response can only be read once).
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve(
          url === "/api/tasks"
            ? new Response(JSON.stringify(tasks), { status: 200 })
            : new Response(JSON.stringify({ state: "logged-out" }), {
                status: 200,
              }),
        ),
      ),
    );

    const { container } = render(<TasksPage />, {
      wrapper: makeQueryWrapper(),
    });
    await screen.findByText("CLI work");
    // Data beat the delay threshold, so no skeleton row was ever painted.
    expect(container.querySelectorAll(".task-row-skeleton").length).toBe(0);
  });

  test("a slow tasks load shows the skeleton, then reveals the real rows", async () => {
    const tasks: TaskSummary[] = [
      summary({ id: "task-1", slug: "cli-work", title: "CLI work" }),
    ];
    let resolveTasks: (value: Response) => void = () => {};
    const tasksPending = new Promise<Response>((resolve) => {
      resolveTasks = resolve;
    });
    // Keep the tasks query slow so the skeleton shows; let sync-status resolve.
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) =>
        url === "/api/tasks"
          ? tasksPending
          : Promise.resolve(
              new Response(JSON.stringify({ state: "logged-out" }), {
                status: 200,
              }),
            ),
      ),
    );

    const { container } = render(<TasksPage />, {
      wrapper: makeQueryWrapper(),
    });

    // Skeleton appears once the load outlasts the delay.
    await waitFor(() => {
      expect(
        container.querySelectorAll(".task-row-skeleton").length,
      ).toBeGreaterThan(0);
    });

    // Data lands → rows reveal and the skeleton layer eventually unmounts.
    resolveTasks(new Response(JSON.stringify(tasks), { status: 200 }));
    await screen.findByText("CLI work");
    await waitFor(() => {
      expect(container.querySelectorAll(".task-row-skeleton").length).toBe(0);
    });
  });

  test("renders task titles from the query payload", async () => {
    const tasks: TaskSummary[] = [
      summary({ id: "task-1", slug: "cli-work", title: "CLI work" }),
      summary({ id: "task-2", slug: "api-work", title: "API work" }),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve(
          url === "/api/tasks"
            ? new Response(JSON.stringify(tasks), { status: 200 })
            : new Response(JSON.stringify({ state: "logged-out" }), {
                status: 200,
              }),
        ),
      ),
    );
    render(<TasksPage />, { wrapper: makeQueryWrapper() });
    await screen.findByText("CLI work");
    expect(screen.getByText("API work")).toBeInTheDocument();
  });

  test("carries the global account control in its header", async () => {
    phone = true;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve(
          url === "/api/tasks"
            ? new Response(JSON.stringify([]), { status: 200 })
            : new Response(
                JSON.stringify({
                  state: "synced",
                  lastSyncedAt: new Date().toISOString(),
                  autoSync: true,
                }),
                { status: 200 },
              ),
        ),
      ),
    );
    render(<TasksPage />, { wrapper: makeQueryWrapper() });

    expect(
      await screen.findByRole("button", { name: /account — last synced/i }),
    ).toBeInTheDocument();
  });

  test("filters by project slug from the URL without exposing the project ID", async () => {
    const tasks: TaskSummary[] = [
      summary({
        id: "main",
        title: "Main checkout task",
        projectRoot: "/work/main",
        projectId: "project-alpha",
        projectSlug: "alpha-app",
      }),
      summary({
        id: "worktree",
        title: "Worktree task",
        projectRoot: "/tmp/alpha-worktree",
        projectId: "project-alpha",
        projectSlug: "alpha-app",
      }),
      summary({
        id: "other",
        title: "Other project task",
        projectId: "project-beta",
        projectSlug: "beta-app",
      }),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve(
          url === "/api/tasks"
            ? new Response(JSON.stringify(tasks), { status: 200 })
            : new Response(JSON.stringify({ state: "logged-out" }), {
                status: 200,
              }),
        ),
      ),
    );

    render(<TasksPage />, {
      wrapper: makeQueryWrapper(["/?project=alpha-app"]),
    });

    expect(await screen.findByText("Main checkout task")).toBeInTheDocument();
    expect(screen.getByText("Worktree task")).toBeInTheDocument();
    expect(screen.queryByText("Other project task")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "alpha-app" })).toBeVisible();
    expect(document.body).not.toHaveTextContent("project-alpha");
  });

  test("clicking archive fires POST to the archive endpoint after the settle time", async () => {
    const tasks: TaskSummary[] = [
      summary({ id: "task-1", slug: "cli-work", title: "CLI work" }),
    ];
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url === "/api/tasks") {
        return Promise.resolve(
          new Response(JSON.stringify(tasks), { status: 200 }),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            id: "task-1",
            archivedAt: "2026-01-01T00:00:00.000Z",
          }),
          { status: 200 },
        ),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(<TasksPage />, {
      wrapper: makeQueryWrapper(),
    });

    // Wait for tasks to load (real timers)
    await screen.findByText("CLI work");

    // Switch to fake timers for the archive animation
    vi.useFakeTimers();

    const row = container.querySelector(".task-row")!;
    fireEvent.mouseEnter(row);
    fireEvent.click(screen.getByRole("button", { name: "Archive CLI work" }));

    // Advance past the 2200ms commit timer
    await vi.advanceTimersByTimeAsync(2200);

    expect(fetchMock).toHaveBeenCalledWith("/api/tasks/cli-work/archive", {
      method: "POST",
      keepalive: true,
    });
  });

  describe("leaving before an archive is sent", () => {
    async function archiveOne() {
      const fetchMock = vi
        .fn()
        .mockImplementation((url: string) =>
          Promise.resolve(
            Response.json(
              url === "/api/tasks"
                ? [
                    summary({
                      id: "task-1",
                      slug: "cli-work",
                      title: "CLI work",
                    }),
                  ]
                : { id: "task-1", archivedAt: "2026-01-01T00:00:00.000Z" },
            ),
          ),
        );
      vi.stubGlobal("fetch", fetchMock);
      const view = render(<TasksPage />, { wrapper: makeQueryWrapper() });
      await screen.findByText("CLI work");
      vi.useFakeTimers();
      fireEvent.click(screen.getByRole("button", { name: "Archive CLI work" }));
      await act(() => vi.advanceTimersByTimeAsync(500));
      const sent = () =>
        fetchMock.mock.calls.filter(([url]) =>
          String(url).endsWith("/archive"),
        );
      expect(sent()).toHaveLength(0);
      return { view, sent };
    }

    test("the list sends it", async () => {
      const { view, sent } = await archiveOne();
      view.unmount();
      await vi.advanceTimersByTimeAsync(5000);
      expect(sent()).toHaveLength(1);
    });

    test("the page sends it, once, in a request that outlives it", async () => {
      const { view, sent } = await archiveOne();
      fireEvent(window, new Event("pagehide"));
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(sent()).toHaveLength(1);
      expect(sent()[0]![1]).toMatchObject({ keepalive: true });
      await act(() => vi.advanceTimersByTimeAsync(5000));
      view.unmount();
      expect(sent()).toHaveLength(1);
    });

    test("an undone archive stays undone", async () => {
      const { view, sent } = await archiveOne();
      fireEvent.click(
        screen.getByRole("button", { name: "Unarchive CLI work" }),
      );
      fireEvent(window, new Event("pagehide"));
      view.unmount();
      await vi.advanceTimersByTimeAsync(5000);
      expect(sent()).toHaveLength(0);
    });
  });

  test("an archived row collapses first and only leaves the list after its exit", async () => {
    const active = [
      summary({ id: "task-1", slug: "cli-work", title: "CLI work" }),
      summary({ id: "task-2", slug: "web-work", title: "Web work" }),
    ];
    let archived = false;
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url === "/api/tasks") {
        const tasks = archived
          ? [
              { ...active[0]!, archivedAt: "2026-01-01T00:00:00.000Z" },
              active[1]!,
            ]
          : active;
        return Promise.resolve(
          new Response(JSON.stringify(tasks), { status: 200 }),
        );
      }
      if (url === "/api/tasks/cli-work/archive") archived = true;
      return Promise.resolve(
        new Response(
          JSON.stringify({
            id: "task-1",
            archivedAt: "2026-01-01T00:00:00.000Z",
          }),
          { status: 200 },
        ),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<TasksPage />, { wrapper: makeQueryWrapper() });
    await screen.findByText("CLI work");
    vi.useFakeTimers();

    const rowFor = (title: string) =>
      screen.queryByText(title)?.closest("li.task-row") ?? null;
    fireEvent.click(screen.getByRole("button", { name: "Archive CLI work" }));

    // Confirmation beat: the row is still fully in the list.
    await act(() => vi.advanceTimersByTimeAsync(ARCHIVE_SUCCESS_HOLD_MS - 1));
    expect(rowFor("CLI work")).not.toHaveClass("is-collapsed");

    // Exit: the row collapses in place, but the archive has not been sent,
    // so no refetch can pull the row out mid-animation.
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(rowFor("CLI work")).toHaveClass("t-row-collapse", "is-collapsed");
    await act(() => vi.advanceTimersByTimeAsync(ARCHIVE_EXIT_MS - 1));
    expect(rowFor("CLI work")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/api/tasks/cli-work/archive",
      expect.anything(),
    );

    // Exit finished: commit the archive; the refetch then unmounts the row.
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(fetchMock).toHaveBeenCalledWith("/api/tasks/cli-work/archive", {
      method: "POST",
      keepalive: true,
    });
    await act(() => vi.advanceTimersByTimeAsync(50));
    expect(rowFor("CLI work")).toBeNull();
    expect(rowFor("Web work")).not.toHaveClass("is-collapsed");
  });

  test("archived tasks stay out of the list, behind a link that keeps the project", async () => {
    const tasks = [
      summary({ id: "open", title: "Open task" }),
      summary({
        id: "done",
        title: "Done task",
        archivedAt: "2020-06-01T00:00:00.000Z",
      }),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        Response.json(url === "/api/tasks" ? tasks : {}),
      ),
    );
    render(<TasksPage />, {
      wrapper: makeQueryWrapper(["/tasks?project=trace-v2"]),
    });

    expect(await screen.findByText("Open task")).toBeVisible();
    expect(screen.queryByText("Done task")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "trace-v2" })).toBeVisible();
    expect(screen.getByRole("link", { name: "1 archived" })).toHaveAttribute(
      "href",
      "/archived?project=trace-v2",
    );
    // One project leaves nothing to group by.
    expect(
      screen.queryByRole("group", { name: "Group tasks by" }),
    ).not.toBeInTheDocument();
  });

  test("clicking pin POSTs to the pin endpoint and the row moves into the Pinned section", async () => {
    const unpinned = [
      summary({ id: "task-1", slug: "cli-work", title: "CLI work" }),
    ];
    const pinned = [
      summary({
        id: "task-1",
        slug: "cli-work",
        title: "CLI work",
        pinnedAt: "2026-01-01T00:00:00.000Z",
      }),
    ];
    let pinCalled = false;
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url === "/api/tasks") {
        return Promise.resolve(
          new Response(JSON.stringify(pinCalled ? pinned : unpinned), {
            status: 200,
          }),
        );
      }
      if (url === "/api/sync/status") {
        return Promise.resolve(
          new Response(JSON.stringify({ state: "logged-out" }), {
            status: 200,
          }),
        );
      }
      pinCalled = true;
      return Promise.resolve(
        new Response(
          JSON.stringify({
            id: "task-1",
            pinnedAt: "2026-01-01T00:00:00.000Z",
          }),
          { status: 200 },
        ),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(<TasksPage />, {
      wrapper: makeQueryWrapper(),
    });
    await screen.findByText("CLI work");
    expect(
      container.querySelector(".task-list-pinned"),
    ).not.toBeInTheDocument();

    const row = container.querySelector(".task-row")!;
    fireEvent.mouseEnter(row);
    fireEvent.click(screen.getByRole("button", { name: "Pin CLI work" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/tasks/cli-work/pin", {
        method: "POST",
      });
    });
    // Invalidation refetches the pinned payload; the row moves into the section.
    await waitFor(() => {
      expect(container.querySelector(".task-list-pinned")).toBeInTheDocument();
    });
    expect(
      container.querySelector(".task-list-pinned .task-row"),
    ).toBeInTheDocument();
  });

  test("clicking unpin on a pinned row POSTs to the unpin endpoint", async () => {
    const tasks = [
      summary({
        id: "task-1",
        slug: "cli-work",
        title: "CLI work",
        pinnedAt: "2026-01-01T00:00:00.000Z",
      }),
    ];
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url === "/api/tasks") {
        return Promise.resolve(
          new Response(JSON.stringify(tasks), { status: 200 }),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ id: "task-1", pinnedAt: null }), {
          status: 200,
        }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(<TasksPage />, {
      wrapper: makeQueryWrapper(),
    });
    await screen.findByText("CLI work");

    const row = container.querySelector(".task-list-pinned .task-row")!;
    fireEvent.mouseEnter(row);
    fireEvent.click(screen.getByRole("button", { name: "Unpin CLI work" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/tasks/cli-work/unpin", {
        method: "POST",
      });
    });
  });
});

describe("TaskList rendering", () => {
  test("keeps every task visible, sorted by lastActivityAt desc within its group", () => {
    const tasks: TaskSummary[] = [
      summary({
        id: "a",
        projectRoot: "/work/alpha",
        lastActivityAt: "2020-01-01T00:00:00.000Z",
      }),
      summary({
        id: "b",
        projectRoot: "/work/beta",
        lastActivityAt: "2020-03-01T00:00:00.000Z",
      }),
      summary({
        id: "c",
        projectRoot: "/work/alpha",
        lastActivityAt: "2020-02-01T00:00:00.000Z",
      }),
    ];

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TaskList tasks={tasks} />
      </MemoryRouter>,
    );

    // b (March) before c (Feb) before a (Jan) — flat recency order across projects
    const idxB = html.indexOf('href="/task/b"');
    const idxC = html.indexOf('href="/task/c"');
    const idxA = html.indexOf('href="/task/a"');
    expect(idxB).toBeLessThan(idxC);
    expect(idxC).toBeLessThan(idxA);
  });

  test("each row carries a project lane with the persisted project slug", () => {
    const tasks: TaskSummary[] = [
      summary({
        id: "task-1",
        title: "CLI work",
        projectRoot: "/work/renamed-checkout",
        projectSlug: "trace-v2",
      }),
    ];

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TaskList tasks={tasks} />
      </MemoryRouter>,
    );

    expect(html).toContain("task-row-project");
    expect(html).toContain("trace-v2");
    expect(html).not.toContain("renamed-checkout");
  });

  test("renders each row with title, relative time and compact token total", () => {
    const tasks: TaskSummary[] = [
      summary({
        id: "task-1",
        title: "CLI work",
        lastActivityAt: "2020-03-15T00:00:00.000Z",
        tokenTotals: {
          inputTokens: 81123,
          outputTokens: 5,
          cacheCreationInputTokens: 999,
          cacheReadInputTokens: 1_000_000,
          totalTokens: 16_317_514,
        },
      }),
    ];

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TaskList tasks={tasks} />
      </MemoryRouter>,
    );

    expect(html).toContain("CLI work");
    expect(html).toContain('href="/task/task-1"');
    // An old timestamp compacts to month + year; the full date is in the title.
    expect(html).toContain("Mar &#x27;20");
    expect(html).toMatch(/title="Last active Mar 1[45], 2020/);
    // The visible figure is fresh spend (input + output).
    expect(html).toContain("81K");
    expect(html).not.toContain("16.3M");
    // The full breakdown is available on hover.
    expect(html).toContain("total 16317514");
  });

  test("renders a distinct untitled fallback when the title is a raw UUID", () => {
    const id = "550e8400-e29b-41d4-a716-446655440000";
    const tasks: TaskSummary[] = [summary({ id, title: id })];

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TaskList tasks={tasks} />
      </MemoryRouter>,
    );

    expect(html).toContain("task-row-untitled");
    expect(html).toContain("Untitled task");
  });

  test("does not flag a human-authored title as untitled", () => {
    const tasks: TaskSummary[] = [
      summary({
        id: "550e8400-e29b-41d4-a716-446655440000",
        title: "Refactor the store",
      }),
    ];

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TaskList tasks={tasks} />
      </MemoryRouter>,
    );

    expect(html).not.toContain("task-row-untitled");
    expect(html).toContain("Refactor the store");
  });

  test("links a row by its slug; slug is not shown as text in the row", () => {
    const tasks: TaskSummary[] = [
      summary({
        id: "550e8400-e29b-41d4-a716-446655440000",
        slug: "manual-break-start-sounds",
        title: "Manual Break Start & Sounds",
      }),
    ];

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TaskList tasks={tasks} />
      </MemoryRouter>,
    );

    expect(html).toContain('href="/task/manual-break-start-sounds"');
    expect(html).not.toContain(
      'href="/task/550e8400-e29b-41d4-a716-446655440000"',
    );
    expect(html).not.toContain("task-row-slug");
  });

  test("renders a description below the title of a task touched this week", () => {
    const tasks: TaskSummary[] = [
      summary({
        id: "task-1",
        title: "CLI work",
        description: "Improve the CLI startup time",
        lastActivityAt: new Date().toISOString(),
      }),
    ];

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TaskList tasks={tasks} />
      </MemoryRouter>,
    );

    expect(html).toContain("CLI work");
    expect(html).toContain("Improve the CLI startup time");
    expect(html).toContain("task-row-description");
  });

  test("a next step takes the description's place; a blank one does not", () => {
    const now = new Date().toISOString();
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TaskList
          tasks={[
            summary({
              id: "a",
              title: "A",
              description: "What A is",
              nextStep: "Ship A",
              lastActivityAt: now,
            }),
            summary({
              id: "b",
              title: "B",
              description: "What B is",
              nextStep: "  ",
              lastActivityAt: now,
            }),
          ]}
        />
      </MemoryRouter>,
    );
    expect(html).toContain("Ship A");
    expect(html).not.toContain("What A is");
    expect(html).toContain("What B is");
  });

  test("an older task keeps its next step, an archived one does not", () => {
    const old = "2020-01-01T00:00:00.000Z";
    render(
      <MemoryRouter>
        <TaskList
          tasks={[
            summary({
              id: "a",
              title: "A",
              description: "What A is",
              nextStep: "Ship A",
              lastActivityAt: old,
            }),
          ]}
        />
        <TaskRow
          compact
          task={summary({
            id: "b",
            title: "B",
            nextStep: "Ship B",
            lastActivityAt: old,
            archivedAt: old,
          })}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("Ship A")).toBeInTheDocument();
    expect(screen.queryByText("What A is")).not.toBeInTheDocument();
    expect(screen.queryByText("Ship B")).not.toBeInTheDocument();
  });

  test("renders no description element when description is absent", () => {
    const tasks: TaskSummary[] = [summary({ id: "task-1", title: "CLI work" })];

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TaskList tasks={tasks} />
      </MemoryRouter>,
    );

    expect(html).not.toContain("task-row-description");
  });

  test("shows no agent or docs icons on the row", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TaskList
          tasks={[
            summary({
              id: "task-1",
              title: "Work",
              agentTools: ["claude", "codex", "cursor"],
              hasDocs: true,
            }),
          ]}
        />
      </MemoryRouter>,
    );

    expect(html).not.toContain('aria-label="Claude"');
    expect(html).not.toContain("agent-avatar");
    expect(html).not.toContain("docs-indicator");
  });

  test("marks missing tokens with a dash and brightens a million or more", () => {
    const { container } = render(
      <MemoryRouter>
        <TaskList
          tasks={[
            summary({ id: "none", title: "None" }),
            summary({
              id: "big",
              title: "Big",
              tokenTotals: { ...tokens(0), inputTokens: 1_900_000 },
            }),
          ]}
        />
      </MemoryRouter>,
    );

    const lane = (title: string) =>
      screen.getByText(title).closest("li")!.querySelector(".task-row-tokens")!;
    expect(lane("None")).toHaveTextContent("—");
    expect(lane("Big")).toHaveTextContent("1.9M");
    expect(lane("Big")).toHaveClass("text-text");
    expect(container.querySelectorAll("li")).toHaveLength(2);
  });

  test("empty state shows 'No tasks in this view.' when list is empty", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TaskList tasks={[]} />
      </MemoryRouter>,
    );

    expect(html).toContain("No tasks in this view.");
  });

  test("renders an archive button for each active row", () => {
    const tasks: TaskSummary[] = [
      summary({
        id: "task-1",
        slug: "cli-work",
        title: "CLI work",
      }),
    ];

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TaskList tasks={tasks} onArchive={() => undefined} />
      </MemoryRouter>,
    );

    expect(html).toContain('aria-label="Archive CLI work"');
  });

  test("renders a copy re-enter prompt action carrying the built prompt", () => {
    const tasks: TaskSummary[] = [
      summary({ id: "task-1", slug: "cli-work", title: "CLI work" }),
    ];

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TaskList tasks={tasks} onArchive={() => undefined} />
      </MemoryRouter>,
    );

    expect(html).toContain('aria-label="Copy re-enter prompt"');
    expect(html).toContain(
      "Re-enter the eqnx task &quot;CLI work&quot; (cli-work)",
    );
  });

  test("shows the copy-prompt action on archived rows too", () => {
    const tasks: TaskSummary[] = [
      summary({
        id: "task-1",
        slug: "cli-work",
        title: "CLI work",
        archivedAt: "2026-06-04T20:00:00.000Z",
      }),
    ];

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TaskList tasks={tasks} onUnarchive={() => undefined} />
      </MemoryRouter>,
    );

    expect(html).toContain('aria-label="Copy re-enter prompt"');
    expect(html).toContain('aria-label="Unarchive CLI work"');
  });

  test("renders archived rows muted with an unarchive button", () => {
    const tasks: TaskSummary[] = [
      summary({
        id: "task-1",
        slug: "cli-work",
        title: "CLI work",
        archivedAt: "2026-06-04T20:00:00.000Z",
      }),
    ];

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TaskList tasks={tasks} onUnarchive={() => undefined} />
      </MemoryRouter>,
    );

    expect(html).toContain("task-row-archived");
    expect(html).toContain('aria-label="Unarchive CLI work"');
    expect(html).not.toContain('aria-label="Archive CLI work"');
  });
});

describe("TaskList pinned section", () => {
  test("pinned tasks render in a Pinned section above the rest, moved not duplicated", () => {
    const tasks: TaskSummary[] = [
      summary({
        id: "recent-unpinned",
        title: "Recent unpinned",
        lastActivityAt: "2020-06-01T00:00:00.000Z",
      }),
      summary({
        id: "old-pinned",
        title: "Old pinned",
        pinnedAt: "2020-01-01T00:00:00.000Z",
        lastActivityAt: "2020-02-01T00:00:00.000Z",
      }),
    ];

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TaskList tasks={tasks} />
      </MemoryRouter>,
    );

    expect(html).toContain("task-list-pinned");
    // The pinned row leads despite older activity.
    const idxPinned = html.indexOf('href="/task/old-pinned"');
    const idxUnpinned = html.indexOf('href="/task/recent-unpinned"');
    expect(idxPinned).toBeGreaterThan(-1);
    expect(idxPinned).toBeLessThan(idxUnpinned);
    // Moved, not duplicated.
    expect(html.indexOf('href="/task/old-pinned"')).toBe(
      html.lastIndexOf('href="/task/old-pinned"'),
    );
  });

  test("pinned section sorts its rows by activity", () => {
    const tasks: TaskSummary[] = [
      summary({
        id: "pinned-old",
        pinnedAt: "2020-01-05T00:00:00.000Z",
        lastActivityAt: "2020-01-01T00:00:00.000Z",
      }),
      summary({
        id: "pinned-new",
        pinnedAt: "2020-01-01T00:00:00.000Z",
        lastActivityAt: "2020-03-01T00:00:00.000Z",
      }),
    ];

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TaskList tasks={tasks} />
      </MemoryRouter>,
    );

    expect(html.indexOf('href="/task/pinned-new"')).toBeLessThan(
      html.indexOf('href="/task/pinned-old"'),
    );
  });

  test("groups by Pinned, Today, This week and Earlier, compacting only Earlier", () => {
    const daysAgo = (days: number) => {
      const date = new Date();
      date.setDate(date.getDate() - days);
      return date.toISOString();
    };
    render(
      <MemoryRouter>
        <TaskList
          tasks={[
            summary({
              id: "old",
              title: "Old",
              description: "Old notes",
              lastActivityAt: daysAgo(30),
            }),
            summary({
              id: "week",
              title: "Week",
              description: "Week notes",
              lastActivityAt: daysAgo(3),
            }),
            summary({
              id: "today",
              title: "Today task",
              lastActivityAt: daysAgo(0),
            }),
            summary({
              id: "pin",
              title: "Pin",
              description: "Pin notes",
              pinnedAt: daysAgo(40),
              lastActivityAt: daysAgo(40),
            }),
          ]}
        />
      </MemoryRouter>,
    );

    expect(
      screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent),
    ).toEqual(["Pinned", "Today", "This week", "Earlier"]);
    expect(screen.getByText("Pin notes")).toBeInTheDocument();
    expect(screen.getByText("Week notes")).toBeInTheDocument();
    expect(screen.queryByText("Old notes")).not.toBeInTheDocument();
  });

  test("no Pinned section renders when nothing is pinned", () => {
    const tasks: TaskSummary[] = [summary({ id: "task-1", title: "CLI work" })];

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TaskList tasks={tasks} />
      </MemoryRouter>,
    );

    expect(html).not.toContain("task-list-pinned");
    expect(html).not.toContain(">Pinned<");
  });

  test("an archived pinned task stays out of the Pinned section", () => {
    const tasks: TaskSummary[] = [
      summary({
        id: "task-1",
        title: "CLI work",
        pinnedAt: "2020-01-01T00:00:00.000Z",
        archivedAt: "2020-06-01T00:00:00.000Z",
      }),
    ];

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TaskList tasks={tasks} />
      </MemoryRouter>,
    );

    expect(html).not.toContain("task-list-pinned");
    expect(html).toContain('href="/task/task-1"');
  });
});

describe("TaskList projects view", () => {
  test("drops the project lane inside a project and tags its pinned tasks", () => {
    const project = (slug: string) => ({
      projectId: `project-${slug}`,
      projectSlug: slug,
    });
    const { container } = render(
      <MemoryRouter>
        <TaskList
          view="projects"
          tasks={[
            summary({ id: "a1", title: "A1", ...project("alpha") }),
            summary({
              id: "a2",
              title: "A2",
              pinnedAt: "2020-01-01T00:00:00.000Z",
              ...project("alpha"),
            }),
            summary({ id: "b1", title: "B1", ...project("beta") }),
            summary({ id: "c1", title: "C1", ...project("gamma") }),
          ]}
        />
      </MemoryRouter>,
    );

    expect(
      screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent),
    ).toEqual(["alpha", "One-task projects"]);
    expect(screen.getByText("2 tasks")).toBeInTheDocument();
    expect(screen.getByText("2 projects")).toBeInTheDocument();
    expect(screen.getAllByText("pinned")).toHaveLength(1);
    expect(
      [...container.querySelectorAll(".task-row-project")].map(
        (lane) => lane.textContent,
      ),
    ).toEqual(["beta", "gamma"]);
  });
});

describe("list controls", () => {
  test("the view toggle switches to projects and back from the page", async () => {
    const tasks = [
      summary({ id: "a", title: "A" }),
      summary({ id: "b", title: "B" }),
    ];
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementation((url: string) =>
          Promise.resolve(
            Response.json(
              url === "/api/tasks" ? tasks : { state: "logged-out" },
            ),
          ),
        ),
    );
    render(<TasksPage />, { wrapper: makeQueryWrapper() });
    await screen.findByText("A");

    fireEvent.click(screen.getByRole("button", { name: "By project" }));
    expect(
      screen.getByRole("heading", { name: "trace-v2" }),
    ).toBeInTheDocument();
    expect(screen.getByText("2 open across 1 project")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "By project" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    fireEvent.click(screen.getByRole("button", { name: "By date" }));
    expect(
      screen.getByRole("heading", { name: "Earlier" }),
    ).toBeInTheDocument();
  });

  test("the view toggle marks only the current view as pressed", () => {
    render(<ViewToggle view="recent" onViewChange={() => undefined} />);
    expect(screen.getByRole("button", { name: "By date" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "By project" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });
});

describe("ProjectFilter", () => {
  test("shows the selection and reports a slug without exposing its ID", async () => {
    const onProjectChange = vi.fn();
    render(
      <ProjectFilter
        projects={[
          { projectId: "project-alpha", projectSlug: "alpha-app", count: 3 },
        ]}
        selectedProjectSlug={null}
        onProjectChange={onProjectChange}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Project filter: All projects" }),
    );
    fireEvent.click(await screen.findByText("alpha-app"));

    expect(onProjectChange).toHaveBeenCalledWith("alpha-app");
  });
});

describe("TaskRow hover-swap", () => {
  test("hovering a row hides the meta cluster and reveals the actions", () => {
    const tasks: TaskSummary[] = [summary({ id: "task-1", title: "CLI work" })];
    const { container } = render(
      <MemoryRouter>
        <TaskList tasks={tasks} onArchive={() => undefined} />
      </MemoryRouter>,
    );

    const meta = container.querySelector(".task-row-meta")!;
    const actions = container.querySelector(".task-row-actions")!;
    const row = container.querySelector(".task-row")!;

    expect(meta).not.toHaveClass("opacity-0");
    expect(actions).toHaveClass("opacity-0");

    fireEvent.mouseEnter(row);

    expect(meta).toHaveClass("opacity-0");
    expect(actions).not.toHaveClass("opacity-0");
  });

  test("mouse leave restores meta and hides actions", () => {
    const tasks: TaskSummary[] = [summary({ id: "task-1", title: "CLI work" })];
    const { container } = render(
      <MemoryRouter>
        <TaskList tasks={tasks} onArchive={() => undefined} />
      </MemoryRouter>,
    );

    const meta = container.querySelector(".task-row-meta")!;
    const actions = container.querySelector(".task-row-actions")!;
    const row = container.querySelector(".task-row")!;

    fireEvent.mouseEnter(row);
    fireEvent.mouseLeave(row);

    expect(meta).not.toHaveClass("opacity-0");
    expect(actions).toHaveClass("opacity-0");
  });

  test("Re-enter button shows Copied aria-label after click", async () => {
    const tasks: TaskSummary[] = [
      summary({ id: "task-1", slug: "cli-work", title: "CLI work" }),
    ];
    render(
      <MemoryRouter>
        <TaskList tasks={tasks} />
      </MemoryRouter>,
    );

    const btn = screen.getByRole("button", { name: "Copy re-enter prompt" });
    fireEvent.click(btn);

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Copied" }),
      ).toBeInTheDocument();
    });
  });

  test("clicking archive button calls onArchive after the confirmation window", async () => {
    vi.useFakeTimers();
    const onArchive = vi.fn();
    const tasks: TaskSummary[] = [
      summary({ id: "task-1", slug: "cli-work", title: "CLI work" }),
    ];
    const { container } = render(
      <MemoryRouter>
        <TaskList tasks={tasks} onArchive={onArchive} />
      </MemoryRouter>,
    );

    const row = container.querySelector(".task-row")!;
    fireEvent.mouseEnter(row);

    const archiveBtn = screen.getByRole("button", { name: "Archive CLI work" });
    fireEvent.click(archiveBtn);

    expect(onArchive).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2200);

    expect(onArchive).toHaveBeenCalledWith(
      expect.objectContaining({ id: "task-1" }),
    );
  });

  test("archive button swaps to a held success check after click", async () => {
    vi.useFakeTimers();
    const onArchive = vi.fn().mockResolvedValue(undefined);
    const tasks: TaskSummary[] = [
      summary({ id: "task-1", slug: "cli-work", title: "CLI work" }),
    ];
    const { container } = render(
      <MemoryRouter>
        <TaskList tasks={tasks} onArchive={onArchive} />
      </MemoryRouter>,
    );

    const row = container.querySelector(".task-row")!;
    fireEvent.mouseEnter(row);

    const archiveBtn = screen.getByRole("button", { name: "Archive CLI work" });
    expect(archiveBtn).not.toHaveAttribute("title");
    fireEvent.click(archiveBtn);

    expect(onArchive).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Unarchive CLI work" }),
    ).toBeEnabled();
    fireEvent.mouseLeave(row);
    expect(container.querySelector(".task-row-actions")).not.toHaveClass(
      "opacity-0",
    );
    expect(container.querySelector(".t-success-check")).toHaveAttribute(
      "data-state",
      "in",
    );
  });

  test("clicking success archive button cancels the pending archive", async () => {
    vi.useFakeTimers();
    const onArchive = vi.fn().mockResolvedValue(undefined);
    const tasks: TaskSummary[] = [
      summary({ id: "task-1", slug: "cli-work", title: "CLI work" }),
    ];
    const { container } = render(
      <MemoryRouter>
        <TaskList tasks={tasks} onArchive={onArchive} />
      </MemoryRouter>,
    );

    const row = container.querySelector(".task-row")!;
    fireEvent.mouseEnter(row);

    fireEvent.click(screen.getByRole("button", { name: "Archive CLI work" }));
    fireEvent.click(screen.getByRole("button", { name: "Unarchive CLI work" }));
    await vi.advanceTimersByTimeAsync(2200);

    expect(onArchive).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Archive CLI work" }),
    ).toBeInTheDocument();
  });

  test("renders a pin button for an unpinned active row; clicking calls onPin", () => {
    const onPin = vi.fn();
    const tasks: TaskSummary[] = [
      summary({ id: "task-1", slug: "cli-work", title: "CLI work" }),
    ];
    const { container } = render(
      <MemoryRouter>
        <TaskList tasks={tasks} onPin={onPin} />
      </MemoryRouter>,
    );

    const row = container.querySelector(".task-row")!;
    fireEvent.mouseEnter(row);

    const pinBtn = screen.getByRole("button", { name: "Pin CLI work" });
    fireEvent.click(pinBtn);

    expect(onPin).toHaveBeenCalledWith(
      expect.objectContaining({ id: "task-1" }),
    );
  });

  test("renders an unpin button for a pinned row; clicking calls onUnpin", () => {
    const onUnpin = vi.fn();
    const tasks: TaskSummary[] = [
      summary({
        id: "task-1",
        slug: "cli-work",
        title: "CLI work",
        pinnedAt: "2026-01-01T00:00:00.000Z",
      }),
    ];
    const { container } = render(
      <MemoryRouter>
        <TaskList tasks={tasks} onPin={() => undefined} onUnpin={onUnpin} />
      </MemoryRouter>,
    );

    const row = container.querySelector(".task-row")!;
    fireEvent.mouseEnter(row);

    expect(
      screen.queryByRole("button", { name: "Pin CLI work" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Unpin CLI work" }));

    expect(onUnpin).toHaveBeenCalledWith(
      expect.objectContaining({ id: "task-1" }),
    );
  });

  test("archived rows carry no pin toggle", () => {
    const tasks: TaskSummary[] = [
      summary({
        id: "task-1",
        slug: "cli-work",
        title: "CLI work",
        archivedAt: "2026-01-01T00:00:00.000Z",
      }),
    ];
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TaskList
          tasks={tasks}
          onPin={() => undefined}
          onUnpin={() => undefined}
          onUnarchive={() => undefined}
        />
      </MemoryRouter>,
    );

    expect(html).not.toContain('aria-label="Pin CLI work"');
    expect(html).not.toContain('aria-label="Unpin CLI work"');
  });

  test("the archive commits exactly when the stylesheet's collapse ends", () => {
    const css = readFileSync("src/index.css", "utf8");
    expect(css).toContain(`--row-collapse-dur: ${ARCHIVE_EXIT_MS}ms;`);
  });

  test("leaving the page mid-collapse still unarchives", () => {
    document.documentElement.style.setProperty("--row-collapse-dur", "350ms");
    const onUnarchive = vi.fn();
    const { unmount } = render(
      <MemoryRouter>
        <TaskList
          tasks={[
            summary({
              id: "task-1",
              title: "CLI work",
              archivedAt: "2026-01-01T00:00:00.000Z",
            }),
          ]}
          onUnarchive={onUnarchive}
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Unarchive CLI work" }));
    expect(onUnarchive).not.toHaveBeenCalled();
    unmount();
    expect(onUnarchive).toHaveBeenCalledOnce();
    document.documentElement.style.removeProperty("--row-collapse-dur");
  });

  test("clicking unarchive button calls onUnarchive with the task", () => {
    const onUnarchive = vi.fn();
    const tasks: TaskSummary[] = [
      summary({
        id: "task-1",
        slug: "cli-work",
        title: "CLI work",
        archivedAt: "2026-01-01T00:00:00.000Z",
      }),
    ];
    const { container } = render(
      <MemoryRouter>
        <TaskList tasks={tasks} onUnarchive={onUnarchive} />
      </MemoryRouter>,
    );

    const row = container.querySelector(".task-row")!;
    fireEvent.mouseEnter(row);

    const unarchiveBtn = screen.getByRole("button", {
      name: "Unarchive CLI work",
    });
    fireEvent.click(unarchiveBtn);

    expect(onUnarchive).toHaveBeenCalledWith(
      expect.objectContaining({ id: "task-1" }),
    );
  });
});

describe("TaskRow archive suggestion", () => {
  const looksDone = () =>
    summary({
      id: "task-1",
      slug: "cli-work",
      title: "CLI work",
      archiveSuggested: true,
    });

  test("a row that looks done offers archiving in place, without archiving", () => {
    const onArchive = vi.fn();
    render(
      <MemoryRouter>
        <TaskList
          tasks={[looksDone()]}
          onArchive={onArchive}
          onDismissArchiveSuggestion={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Looks done")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Archive CLI work (looks done)" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", {
        name: "Dismiss archive suggestion for CLI work",
      }),
    ).toBeVisible();
    expect(onArchive).not.toHaveBeenCalled();
  });

  test("taking the suggestion archives through the row's usual settle window", async () => {
    vi.useFakeTimers();
    const onArchive = vi.fn().mockResolvedValue(undefined);
    render(
      <MemoryRouter>
        <TaskList
          tasks={[looksDone()]}
          onArchive={onArchive}
          onDismissArchiveSuggestion={vi.fn()}
        />
      </MemoryRouter>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Archive CLI work (looks done)" }),
    );
    expect(onArchive).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2200);

    expect(onArchive).toHaveBeenCalledWith(
      expect.objectContaining({ id: "task-1" }),
    );
  });

  test("dismissing reports the task and never archives it", () => {
    const onArchive = vi.fn();
    const onDismiss = vi.fn();
    render(
      <MemoryRouter>
        <TaskList
          tasks={[looksDone()]}
          onArchive={onArchive}
          onDismissArchiveSuggestion={onDismiss}
        />
      </MemoryRouter>,
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Dismiss archive suggestion for CLI work",
      }),
    );

    expect(onDismiss).toHaveBeenCalledWith(
      expect.objectContaining({ id: "task-1" }),
    );
    expect(onArchive).not.toHaveBeenCalled();
  });

  test("no suggestion shows without the flag, on archived rows, or read-only", () => {
    const { rerender } = render(
      <MemoryRouter>
        <TaskList
          tasks={[summary({ id: "task-1", title: "CLI work" })]}
          onArchive={vi.fn()}
          onDismissArchiveSuggestion={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(screen.queryByText("Looks done")).not.toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <TaskList
          tasks={[
            summary({
              id: "task-1",
              title: "CLI work",
              archiveSuggested: true,
              archivedAt: "2026-01-01T00:00:00.000Z",
            }),
          ]}
          onArchive={vi.fn()}
          onUnarchive={vi.fn()}
          onDismissArchiveSuggestion={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(screen.queryByText("Looks done")).not.toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <TaskList tasks={[looksDone()]} readOnly />
      </MemoryRouter>,
    );
    expect(screen.queryByText("Looks done")).not.toBeInTheDocument();
  });

  test("the tasks page POSTs a dismissal to the API", async () => {
    const tasks = [looksDone()];
    const fetchMock = vi
      .fn()
      .mockImplementation((url: string) =>
        Promise.resolve(
          new Response(
            JSON.stringify(url === "/api/tasks" ? tasks : { id: "task-1" }),
            { status: 200 },
          ),
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    render(<TasksPage />, { wrapper: makeQueryWrapper() });

    fireEvent.click(
      await screen.findByRole("button", {
        name: "Dismiss archive suggestion for CLI work",
      }),
    );

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/tasks/cli-work/dismiss-archive-suggestion",
        { method: "POST" },
      ),
    );
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/api/tasks/cli-work/archive",
      expect.anything(),
    );
  });
});
