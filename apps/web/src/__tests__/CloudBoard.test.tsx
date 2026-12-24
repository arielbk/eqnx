// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "../App.tsx";
import { CloudSession } from "../lib/cloud-session.ts";
import { UnsupportedOperationError } from "../lib/trace-data-source.ts";
import { cloudTask, FakeSyncServer, ORIGIN } from "./fake-sync-server.ts";

let server: FakeSyncServer;

beforeEach(() => {
  server = new FakeSyncServer();
  vi.stubGlobal("fetch", server.fetch);
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: false,
    media,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollIntoView = () => {};
  window.history.replaceState(null, "", "/tasks");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function openBoard(path = "/tasks") {
  window.history.replaceState(null, "", path);
  const session = new CloudSession(ORIGIN);
  // StrictMode remounts effects, as development does.
  const view = render(<App session={session} />, { reactStrictMode: true });
  return { session, ...view };
}

function signedIn(session: CloudSession) {
  const state = session.getState();
  if (state.status !== "signed-in") throw new Error(`It is ${state.status}`);
  return state;
}

const savedKeys = () =>
  Object.keys(localStorage).filter((key) => key.startsWith("eqnx.lastTask"));

async function openMenu() {
  fireEvent.click(await screen.findByRole("button", { name: "Account" }));
}

test("a signed-in board reads tasks from the server with the browser's session", async () => {
  openBoard();
  expect(await screen.findByText("Ada task")).toBeVisible();
  expect(server.fetch).toHaveBeenCalledWith(
    `${ORIGIN}/api/tasks`,
    expect.objectContaining({ credentials: "include", cache: "no-store" }),
  );
});

test("signed out, it offers to sign in and come back to the same page", async () => {
  server.account = null;
  openBoard("/task/ada-task?x=1");
  const link = await screen.findByRole("link", { name: "Sign in" });
  const url = new URL(link.getAttribute("href")!);
  expect(url.origin + url.pathname).toBe(`${ORIGIN}/sign-in`);
  expect(url.searchParams.get("return_to")).toBe(
    `${window.location.origin}/task/ada-task?x=1`,
  );
  expect(server.calls("/api/tasks")).toBe(0);
});

test("an account without access is told that local use still works", async () => {
  server.open = false;
  openBoard();
  expect(await screen.findByText("Not open yet")).toBeVisible();
  expect(screen.getByText(/still works on your computer/)).toBeVisible();
  expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
});

test.each([
  ["offline", "Couldn’t reach EQNX."],
  ["broken", "EQNX had a problem answering."],
] as const)(
  "%s is not shown as being signed out, and can be retried",
  async (failure, title) => {
    server.failure = failure;
    openBoard();
    expect(await screen.findByText(title)).toBeVisible();
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();

    server.failure = null;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Ada task")).toBeVisible();
  },
);

test("losing the connection keeps the page and says it is getting old", async () => {
  const { session } = openBoard();
  await screen.findByText("Ada task");
  expect(await screen.findByText("Updated just now")).toBeVisible();

  server.failure = "offline";
  await act(async () => {
    await signedIn(session).queryClient.refetchQueries({ type: "active" });
  });
  expect(await screen.findByText("Couldn’t refresh")).toBeVisible();
  expect(screen.getByText("Ada task")).toBeVisible();

  server.failure = null;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Updated just now")).toBeVisible();
});

test("an expired session clears the board", async () => {
  const { session } = openBoard("/task/ada-task");
  await screen.findByRole("heading", { name: "Ada task" });
  const { queryClient } = signedIn(session);
  await waitFor(() => expect(savedKeys()).toHaveLength(1));

  server.account = null;
  fireEvent(window, new Event("focus"));

  expect(await screen.findByRole("link", { name: "Sign in" })).toBeVisible();
  expect(screen.queryByText("Ada task")).toBeNull();
  expect(queryClient.getQueryCache().getAll()).toEqual([]);
  expect(savedKeys()).toEqual([]);
});

test("signing out clears what was saved and leaves the task's address", async () => {
  const { session } = openBoard("/task/ada-task");
  await screen.findByRole("heading", { name: "Ada task" });
  const { queryClient } = signedIn(session);
  await waitFor(() => expect(savedKeys()).toHaveLength(1));

  await openMenu();
  expect(screen.getByText("ada@example.com")).toBeVisible();
  expect(screen.getByRole("link", { name: "About EQNX" })).toHaveAttribute(
    "href",
    "https://eqnx.ai/home",
  );
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

  expect(await screen.findByRole("link", { name: "Sign in" })).toBeVisible();
  expect(screen.queryByText("Ada task")).toBeNull();
  expect(queryClient.getQueryCache().getAll()).toEqual([]);
  expect(savedKeys()).toEqual([]);
  expect(window.location.pathname).toBe("/");
});

test("a sign-out that didn't reach the server says so and changes nothing", async () => {
  openBoard();
  await screen.findByText("Ada task");
  await openMenu();
  server.failure = "offline";
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(await screen.findByText(/you’re still signed in/)).toBeVisible();
  expect(screen.getByText("Ada task")).toBeVisible();
});

test("another account replaces the first without a trace of it", async () => {
  const { session } = openBoard("/task/ada-task");
  await screen.findByRole("heading", { name: "Ada task" });
  const ada = signedIn(session);
  await waitFor(() => expect(savedKeys()).toHaveLength(1));

  server.account = "bob";
  fireEvent(window, new Event("focus"));

  expect(await screen.findByText("Bob task")).toBeVisible();
  expect(screen.queryByText("Ada task")).toBeNull();
  expect(window.location.pathname).toBe("/tasks");
  expect(signedIn(session).source.key).not.toBe(ada.source.key);
  expect(ada.queryClient.getQueryCache().getAll()).toEqual([]);
  expect(savedKeys().filter((key) => key.endsWith(":ada"))).toEqual([]);
});

test("a late answer for the previous account is dropped", async () => {
  const { session } = openBoard();
  await screen.findByText("Ada task");
  const ada = signedIn(session);

  const release = server.hold("/api/tasks/ada-task/timeline");
  const late = ada.source.request("/api/tasks/ada-task/timeline");
  const outcome = expect(late).rejects.toThrow();
  await new Promise((resolve) => setTimeout(resolve, 5));
  server.account = "bob";
  fireEvent(window, new Event("focus"));
  await screen.findByText("Bob task");
  release();
  await outcome;
  await expect(ada.source.request("/api/tasks")).rejects.toThrow(
    "The signed-in account changed",
  );
});

test("data for an account this tab didn't know about is never shown as the old one's", async () => {
  const { session } = openBoard();
  await screen.findByText("Ada task");
  const ada = signedIn(session);

  // Another tab switched accounts and this one only polls.
  server.account = "bob";
  await expect(ada.source.request("/api/tasks")).rejects.toThrow(
    "The signed-in account changed",
  );
  expect(signedIn(session).user.id).toBe("bob");
});

test("a write is not sent once the account has changed", async () => {
  const { session } = openBoard();
  await screen.findByText("Ada task");
  const { source } = signedIn(session);
  server.account = "bob";
  await expect(
    source.request("/api/tasks/ada-task/pin", { method: "POST" }),
  ).rejects.toThrow("The signed-in account changed");
  expect(server.calls("/api/tasks/ada-task/pin")).toBe(0);
});

test("an identity answer from before signing out can't sign back in", async () => {
  const { session } = openBoard();
  await screen.findByText("Ada task");
  const release = server.hold("/api/me");
  const check = session.check();
  await act(() => session.signOut());
  release();
  await act(() => check);
  expect(session.getState().status).toBe("signed-out");
});

test("signing out in one tab clears the others, and signing in brings them back", async () => {
  const first = new CloudSession(ORIGIN);
  const second = new CloudSession(ORIGIN);
  const stops = [first.start(), second.start()];
  try {
    await vi.waitFor(() => {
      expect(first.getState().status).toBe("signed-in");
      expect(second.getState().status).toBe("signed-in");
    });
    const { queryClient } = signedIn(second);
    queryClient.setQueryData(["x"], "Ada's");

    await first.signOut();
    await vi.waitFor(() => expect(second.getState().status).toBe("signed-out"));
    expect(queryClient.getQueryData(["x"])).toBeUndefined();

    server.account = "bob";
    await first.check();
    await vi.waitFor(() => expect(signedIn(second).user.id).toBe("bob"));
  } finally {
    stops.forEach((stop) => stop());
  }
});

test("it offers archive and pin, but nothing that needs this machine", async () => {
  server.tasks.ada = [cloudTask("Ada task", { archiveSuggested: true })];
  const { session } = openBoard();
  await screen.findByText("Ada task");
  expect(screen.queryByText("Looks done")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Pin Ada task" }));
  expect(
    await screen.findByRole("button", { name: "Unpin Ada task" }),
  ).toBeVisible();

  fireEvent.click(screen.getByRole("link", { name: "Ada task" }));
  fireEvent.click(await screen.findByRole("button", { name: "More actions" }));
  expect(
    await screen.findByRole("button", { name: "Archive task" }),
  ).toBeVisible();
  expect(screen.queryByText("Export task")).toBeNull();

  const { source } = signedIn(session);
  for (const path of [
    "/api/tasks/ada-task/docs/checkbox",
    "/api/tasks/ada-task/export",
    "/api/sync",
    "/api/local-auth/transfers",
  ]) {
    await expect(
      source.request(path, { method: "POST" }),
    ).rejects.toBeInstanceOf(UnsupportedOperationError);
  }
});

test("a task without a project is listed and opens", async () => {
  server.tasks.ada = [
    cloudTask("Ada task", {
      projectId: null as unknown as string,
      projectSlug: null as unknown as string,
    }),
    cloudTask("Second task"),
  ];
  openBoard("/tasks?view=projects");
  fireEvent.click(await screen.findByRole("link", { name: "Ada task" }));
  expect(
    await screen.findByRole("heading", { name: "Ada task" }),
  ).toBeVisible();
});

test("it refetches on focus and while visible, but not in the background", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  openBoard();
  await screen.findByText("Ada task");

  server.tasks.ada = [cloudTask("From the laptop")];
  await act(() => vi.advanceTimersByTimeAsync(5_000));
  fireEvent(window, new Event("focus"));
  expect(await screen.findByText("From the laptop")).toBeVisible();

  server.tasks.ada = [cloudTask("From the chat")];
  await act(() => vi.advanceTimersByTimeAsync(31_000));
  expect(await screen.findByText("From the chat")).toBeVisible();

  const visibility = vi
    .spyOn(document, "visibilityState", "get")
    .mockReturnValue("hidden");
  document.dispatchEvent(new Event("visibilitychange"));
  const before = server.calls("/api/tasks");
  await act(() => vi.advanceTimersByTimeAsync(120_000));
  expect(server.calls("/api/tasks")).toBe(before);
  visibility.mockRestore();
});

test("a doc opens in a drawer over its task, and closing it returns to the task", async () => {
  openBoard("/task/ada-task");
  fireEvent.click(await screen.findByRole("button", { name: "View plan.md" }));
  const drawer = await screen.findByRole("dialog", { name: "plan.md" });
  expect(await screen.findByText("Plan of ada")).toBeVisible();
  expect(window.location.pathname).toBe("/task/ada-task/docs/plan.md");
  expect(document.querySelector("h1")).toHaveTextContent("Ada task");
  expect(drawer).toContainElement(screen.getByText("Plan of ada"));

  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(window.location.pathname).toBe("/task/ada-task"));
});

test("connected apps are listed in plain words and can be disconnected", async () => {
  openBoard();
  await openMenu();
  fireEvent.click(screen.getByRole("link", { name: "Connected apps" }));
  expect(
    await screen.findByText("Can read and change tasks and docs"),
  ).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Disconnect Claude" }));
  fireEvent.click(await screen.findByRole("button", { name: "Disconnect" }));
  expect(await screen.findByText("No apps are connected.")).toBeVisible();
  expect(server.calls("/api/connected-apps/app-1/disconnect")).toBe(1);
});
