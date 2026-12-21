// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { emptyTokenTotals, type TaskSummary } from "@trace/core/browser";
import { App } from "../App.tsx";
import { queryClient } from "../lib/query-client.ts";
import { SameOriginTraceSource } from "../lib/trace-data-source.ts";

const time = "2026-10-22T13:00:00Z";
function task(
  slug: string,
  title: string,
  extra: Partial<TaskSummary> = {},
): TaskSummary {
  return {
    id: `id-${slug}`,
    slug,
    title,
    createdAt: time,
    projectRoot: "/project",
    projectId: "project",
    projectSlug: "web",
    archivedAt: null,
    pinnedAt: null,
    lastActivityAt: time,
    tokenTotals: emptyTokenTotals(),
    hasDocs: false,
    agentTools: [],
    ...extra,
  };
}

const pinned = task("outline", "Topic checklist", {
  pinnedAt: time,
  description: "Approve outline",
});
const current = task("record", "Workshop recording", {
  nextStep: "Watch the cut",
  description: "Old description",
});
const other = task("release", "Ship changes");
const archived = task("retired", "Old project", { archivedAt: time });

// Desktop by default; `wide` decides whether the sidebar may be pinned.
let wide = true;

beforeEach(() => {
  wide = true;
  vi.stubGlobal("matchMedia", (media: string) => ({
    media,
    matches: media.includes("1200px") ? wide : media.includes("min-width"),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.replaceState({}, "", "/");
});

function open(path: string, { details = true, mutations = true } = {}) {
  window.history.replaceState({}, "", path);
  const base = new SameOriginTraceSource();
  let tasks = [pinned, current, other, archived];
  const request = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/tasks") return Response.json(tasks);
    if (url.endsWith("/timeline"))
      return Response.json({
        task: current,
        items: [],
        tokenTotals: current.tokenTotals,
        lastActivityAt: time,
      });
    if (url.endsWith("/docs?path=%2Fplan.md")) return new Response("Plan");
    if (init?.method === "POST") {
      const pinnedAt = url.endsWith("/pin") ? time : null;
      tasks = tasks.map((item) =>
        item.id === other.id ? { ...item, pinnedAt } : item,
      );
      return Response.json({ id: other.id, pinnedAt });
    }
    return Response.json({});
  });
  const result = render(
    <App
      source={{
        ...base,
        connect: base.connect.bind(base),
        capabilities: {
          ...base.capabilities,
          taskDetails: details,
          taskMutations: mutations,
          sync: false,
          account: false,
        },
        request,
      }}
    />,
    // As in main.tsx: development remounts effects, which has closed the sidebar.
    { reactStrictMode: true },
  );
  return { ...result, request };
}

function navigation() {
  return screen.getByRole("navigation", { name: "Task navigation" });
}

function findNavigation() {
  return screen.findByRole("navigation", { name: "Task navigation" });
}

function sidebarButton() {
  return screen.getByRole("button", { name: "Toggle sidebar" });
}

function queryNavigation() {
  return screen.queryByRole("navigation", { name: "Task navigation" });
}

test("a document link remembers just its task, and a project bookmark takes priority", async () => {
  const page = open("/task/record/docs/%2Fplan.md");
  await waitFor(() =>
    expect(localStorage.getItem("eqnx.lastTask:same-origin")).toBe(current.id),
  );
  expect(location.pathname).toBe("/task/record/docs/%2Fplan.md");
  page.unmount();

  const resumed = open("/");
  await waitFor(() => expect(location.pathname).toBe("/task/record"));
  resumed.unmount();

  open("/?project=web");
  await waitFor(() =>
    expect(location.pathname + location.search).toBe("/tasks?project=web"),
  );
});

test.each([archived.id, "missing"])(
  "an unavailable last task (%s) opens the directory",
  async (id) => {
    localStorage.setItem("eqnx.lastTask:same-origin", id);
    open("/");
    await waitFor(() => expect(location.pathname).toBe("/tasks"));
  },
);

test("the sidebar is open on wide screens with pins first, then the current task and recent work", async () => {
  const { request } = open("/task/record");
  const nav = within(await findNavigation());
  await nav.findByRole("link", { name: pinned.title });
  expect(sidebarButton()).toHaveAttribute("aria-expanded", "true");
  expect(nav.queryByRole("link", { name: "Search tasks" })).toBeNull();

  const labels = nav.getAllByRole("heading").map((h) => h.textContent);
  expect(labels).toEqual(["Pinned", "Recent"]);
  const rows = nav
    .getAllByRole("link")
    .filter((link) => link.classList.contains("sidebar-task"))
    .map((link) => link.getAttribute("aria-label"));
  expect(rows).toEqual([pinned.title, current.title, other.title]);
  expect(nav.getByRole("link", { name: current.title })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(nav.getByRole("link", { name: pinned.title })).not.toHaveAttribute(
    "aria-current",
  );
  expect(nav.getByText("Watch the cut")).toBeVisible();
  expect(nav.queryByText("Old description")).toBeNull();
  expect(nav.queryByText("Approve outline")).toBeNull();
  expect(nav.getAllByText("web · no state yet")).toHaveLength(2);
  expect(nav.queryByText(archived.title)).toBeNull();

  fireEvent.click(nav.getByRole("button", { name: "Pin Ship changes" }));
  expect(
    await nav.findByRole("button", { name: "Unpin Ship changes" }),
  ).toBeEnabled();
  expect(request).toHaveBeenCalledWith("/api/tasks/release/pin", {
    method: "POST",
  });
  fireEvent.click(nav.getByRole("button", { name: "Unpin Ship changes" }));
  await nav.findByRole("button", { name: "Pin Ship changes" });
  expect(request).toHaveBeenCalledWith("/api/tasks/release/unpin", {
    method: "POST",
  });
});

test("the bar's button closes and reopens the sidebar, and the choice survives a reload", async () => {
  const page = open("/task/record");
  await findNavigation();
  const button = sidebarButton();
  await userEvent.click(button);
  expect(queryNavigation()).toBeNull();
  expect(button).toHaveFocus();
  expect(button).toHaveAttribute("aria-expanded", "false");
  page.unmount();

  open("/task/record");
  await screen.findByRole("button", { name: "Toggle sidebar" });
  expect(queryNavigation()).toBeNull();
  await userEvent.click(sidebarButton());
  expect(navigation()).toBeVisible();
  // Choosing a task on a wide screen leaves it open.
  fireEvent.click(
    within(navigation()).getByRole("link", { name: other.title }),
  );
  await waitFor(() => expect(location.pathname).toBe("/task/release"));
  expect(navigation()).toBeVisible();
});

test("the bar is the same on the list and a task; only the sidebar button comes and goes", async () => {
  open("/tasks");
  await screen.findByRole("link", { name: pinned.title });
  const bar = screen.getByTestId("top-bar");
  expect(queryNavigation()).toBeNull();
  expect(screen.queryByRole("button", { name: "Toggle sidebar" })).toBeNull();
  expect(
    within(bar).getByRole("button", { name: "Toggle color theme" }),
  ).toBeVisible();
  // Without an account menu, the connection menu carries the theme switch.
  await userEvent.click(
    within(bar).getByRole("button", { name: /^Connection/ }),
  );
  expect(await screen.findByRole("radio", { name: "Light" })).toBeVisible();
  await userEvent.keyboard("{Escape}");

  fireEvent.click(screen.getByRole("link", { name: current.title }));
  await findNavigation();
  expect(screen.getByTestId("top-bar")).toBe(bar);
  const home = within(bar).getByRole("link", { name: "EQNX" });
  expect(home.nextElementSibling).toBe(sidebarButton());
  fireEvent.click(home);
  await waitFor(() => expect(location.pathname).toBe("/tasks"));
  expect(queryNavigation()).toBeNull();
});

test("on narrow desktops the sidebar starts closed and lies over the page", async () => {
  wide = false;
  open("/task/record");
  const button = await screen.findByRole("button", { name: "Toggle sidebar" });
  expect(queryNavigation()).toBeNull();

  await userEvent.click(button);
  expect(navigation()).toBeVisible();
  await userEvent.click(button);
  expect(queryNavigation()).toBeNull();

  await userEvent.click(button);
  await userEvent.keyboard("{Escape}");
  expect(queryNavigation()).toBeNull();
  expect(button).toHaveFocus();

  await userEvent.click(button);
  fireEvent.pointerDown(document.body);
  expect(queryNavigation()).toBeNull();

  await userEvent.click(button);
  fireEvent.click(
    within(navigation()).getByRole("link", { name: other.title }),
  );
  await waitFor(() => expect(location.pathname).toBe("/task/release"));
  expect(queryNavigation()).toBeNull();
  // Opening it here is not remembered as the wide-screen choice.
  expect(localStorage.getItem("eqnx.sidebarPinned")).toBeNull();
});

test("the project menu lists all projects, each project and the archive", async () => {
  open("/tasks?view=projects");
  await screen.findByRole("link", { name: pinned.title });
  await userEvent.click(screen.getByRole("button", { name: "All projects" }));
  const menu = within(await screen.findByRole("dialog", { name: "Projects" }));
  expect(menu.getByRole("link", { name: "All projects" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(menu.getByRole("link", { name: "web" })).toHaveAttribute(
    "href",
    "/tasks?view=projects&project=web",
  );
  await userEvent.click(menu.getByRole("link", { name: "Archived 1" }));
  await waitFor(() => expect(location.pathname).toBe("/archived"));
  expect(screen.getByRole("button", { name: "Archived" })).toBeVisible();
});

test("an empty board renders no sidebar or sidebar button", async () => {
  window.history.replaceState({}, "", "/tasks");
  const base = new SameOriginTraceSource();
  const request = vi.fn(async (url: string) =>
    url === "/api/tasks" ? Response.json([]) : Response.json({}),
  );
  render(
    <App
      source={{
        ...base,
        connect: base.connect.bind(base),
        capabilities: { ...base.capabilities, sync: false, account: false },
        request,
      }}
    />,
  );
  await waitFor(() => expect(request).toHaveBeenCalledWith("/api/tasks"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(
    screen.queryByRole("navigation", { name: "Task navigation" }),
  ).toBeNull();
  expect(screen.queryByRole("button", { name: "Toggle sidebar" })).toBeNull();
});

test("a source without detail access never links or requests a task", async () => {
  const { request } = open("/task/record", {
    details: false,
    mutations: false,
  });
  await waitFor(() => expect(location.pathname).toBe("/tasks"));
  await screen.findByText(pinned.title);
  expect(screen.queryByRole("link", { name: pinned.title })).toBeNull();
  expect(request.mock.calls.some(([url]) => url.endsWith("/timeline"))).toBe(
    false,
  );
});
