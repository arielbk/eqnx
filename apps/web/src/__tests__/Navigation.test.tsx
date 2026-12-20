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

beforeEach(() => {
  vi.stubGlobal("matchMedia", (media: string) => ({
    media,
    matches: media.includes("min-width"),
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
  );
  return { ...result, request };
}

function navigation() {
  return screen.getByRole("navigation", { name: "Task navigation" });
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

test("collapsed navigation shows pins and current, and peeking reveals recent work and actions", async () => {
  const { request } = open("/task/record");
  const rail = navigation();
  const nav = within(rail);
  expect(
    await nav.findByRole("link", { name: pinned.title }),
  ).toHaveTextContent("TC");
  expect(nav.getByRole("link", { name: current.title })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(nav.queryByRole("link", { name: other.title })).toBeNull();

  fireEvent.mouseEnter(rail);
  expect(nav.queryByText("Watch the cut")).toBeNull(); // hover intent
  expect(await nav.findByText("Watch the cut")).toBeVisible();
  expect(nav.queryByText("Old description")).toBeNull();
  expect(nav.getByText("Approve outline")).toBeVisible();
  expect(nav.queryByText(archived.title)).toBeNull();
  fireEvent.click(nav.getByRole("button", { name: "Pin Ship changes" }));
  expect(
    await nav.findByRole("button", { name: "Unpin Ship changes" }),
  ).toBeEnabled();
  expect(request).toHaveBeenCalledWith("/api/tasks/release/pin", {
    method: "POST",
  });
  fireEvent.mouseLeave(rail);
  expect(nav.queryByText("Recent")).toBeNull();
  expect(nav.getByRole("link", { name: other.title })).toHaveTextContent("SC");
  fireEvent.mouseEnter(rail);
  fireEvent.click(await nav.findByRole("button", { name: "Unpin Ship changes" }));
  await nav.findByRole("button", { name: "Pin Ship changes" });
  expect(request).toHaveBeenCalledWith("/api/tasks/release/unpin", {
    method: "POST",
  });
  fireEvent.mouseLeave(rail);
  expect(nav.queryByRole("link", { name: other.title })).toBeNull();
});

test("keyboard peek dismisses with Escape, panel preference survives reload and footer links work", async () => {
  const page = open("/tasks", { mutations: false });
  const nav = within(navigation());
  await nav.findByRole("link", { name: pinned.title });
  await userEvent.tab();
  expect(nav.getByText("Recent")).toBeVisible();
  expect(nav.queryByRole("button", { name: /pin /i })).toBeNull();
  fireEvent.keyDown(navigation(), { key: "Escape" });
  expect(nav.queryByText("Recent")).toBeNull();
  fireEvent.mouseEnter(navigation());
  await nav.findByText("Recent");
  fireEvent.click(nav.getByRole("button", { name: "Keep sidebar open" }));
  page.unmount();

  open("/tasks");
  const resumed = within(navigation());
  fireEvent.click(await resumed.findByRole("link", { name: "Archived 1" }));
  await waitFor(() => expect(location.pathname).toBe("/archived"));
  fireEvent.click(resumed.getByRole("link", { name: "Search tasks" }));
  expect(await screen.findByRole("searchbox")).toHaveFocus();
  expect(location.pathname).toBe("/tasks");
  fireEvent.click(resumed.getByRole("button", { name: "Collapse sidebar" }));
  expect(resumed.queryByText("Recent")).toBeNull();
});

test("a source without detail access never links or requests a task", async () => {
  const { request } = open("/task/record", {
    details: false,
    mutations: false,
  });
  await waitFor(() => expect(location.pathname).toBe("/tasks"));
  fireEvent.mouseEnter(navigation());
  await waitFor(() =>
    expect(navigation().parentElement).toHaveAttribute("data-mode", "peek"),
  );
  expect(
    within(navigation()).queryByRole("link", { name: pinned.title }),
  ).toBeNull();
  expect(request.mock.calls.some(([url]) => url.endsWith("/timeline"))).toBe(
    false,
  );
});
