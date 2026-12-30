// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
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

const rememberedSignIn = () => localStorage.getItem("eqnx.signedIn");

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

const outline = () => document.querySelector(".t-skel-bar");

test("coming back, the board's outline shows while the account is checked, and stays until the tasks are in", async () => {
  localStorage.setItem("eqnx.signedIn", "true");
  const releaseAccount = server.hold("/api/me");
  const releaseTasks = server.hold("/api/tasks");
  const { session } = openBoard();
  expect(screen.getByRole("heading", { name: "Tasks" })).toBeVisible();
  await waitFor(() => expect(outline()).not.toBeNull());
  expect(screen.queryByText(/^Loading/)).toBeNull();
  expect(server.calls("/api/tasks")).toBe(0);
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

  await act(async () => {
    releaseAccount();
    await vi.waitFor(() => signedIn(session));
  });
  // No gap between the two waits.
  expect(outline()).not.toBeNull();
  releaseTasks();
  expect(await screen.findByText("Ada task")).toBeVisible();
});

test("a browser new to the board isn't shown one before signing in", async () => {
  server.account = null;
  const release = server.hold("/api/me");
  openBoard();
  await waitFor(() => expect(outline()).not.toBeNull());
  expect(
    screen.getByRole("status", { name: "Checking your account" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Tasks" })).toBeNull();
  release();
  expect(await screen.findByRole("link", { name: "Sign in" })).toBeVisible();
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
  expect(
    await screen.findByRole("heading", { name: "EQNX Cloud isn’t open yet" }),
  ).toBeVisible();
  expect(screen.getByText(/still works on your computer/)).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Use another account" }),
  ).toBeVisible();
  expect(screen.queryByText(/npm install/)).toBeNull();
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
  expect(rememberedSignIn()).not.toBeNull();

  server.account = null;
  fireEvent(window, new Event("focus"));

  expect(await screen.findByRole("link", { name: "Sign in" })).toBeVisible();
  expect(screen.queryByText("Ada task")).toBeNull();
  expect(queryClient.getQueryCache().getAll()).toEqual([]);
  expect(rememberedSignIn()).toBeNull();
});

test("signing out clears what was saved and leaves the task's address", async () => {
  const { session } = openBoard("/task/ada-task");
  await screen.findByRole("heading", { name: "Ada task" });
  const { queryClient } = signedIn(session);
  expect(rememberedSignIn()).not.toBeNull();

  await openMenu();
  expect(screen.getByRole("link", { name: "About EQNX" })).toHaveAttribute(
    "href",
    "https://eqnx.ai/home",
  );
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

  expect(await screen.findByRole("link", { name: "Sign in" })).toBeVisible();
  expect(screen.queryByText("Ada task")).toBeNull();
  expect(queryClient.getQueryCache().getAll()).toEqual([]);
  expect(rememberedSignIn()).toBeNull();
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

  server.account = "bob";
  fireEvent(window, new Event("focus"));

  expect(await screen.findByText("Bob task")).toBeVisible();
  expect(screen.queryByText("Ada task")).toBeNull();
  expect(window.location.pathname).toBe("/tasks");
  expect(signedIn(session).source.key).not.toBe(ada.source.key);
  expect(ada.queryClient.getQueryCache().getAll()).toEqual([]);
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

test("a write meant for the account that left changes nothing, and moves on to the new one", async () => {
  const { session } = openBoard();
  await screen.findByText("Ada task");
  const { source } = signedIn(session);
  server.account = "bob";
  // The same address is somebody else's task now.
  server.tasks.bob = [cloudTask("Ada task")];
  await expect(
    source.request("/api/tasks/ada-task/pin", { method: "POST" }),
  ).rejects.toThrow("The signed-in account changed");
  expect(server.tasks.bob[0]!.pinnedAt).toBeNull();
  expect(signedIn(session).user.id).toBe("bob");
});

test("signing out never signs out the account that took this one's place", async () => {
  const { session } = openBoard();
  await screen.findByText("Ada task");
  server.account = "bob";
  await session.signOut();
  expect(server.account).toBe("bob");
  expect(signedIn(session).user.id).toBe("bob");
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
  fireEvent.click(screen.getByRole("link", { name: "Ada task" }));
  const openActions = async () =>
    fireEvent.click(
      await screen.findByRole("button", { name: "More actions" }),
    );
  await openActions();
  fireEvent.click(await screen.findByRole("button", { name: "Pin task" }));
  await waitFor(() => expect(server.tasks.ada![0]!.pinnedAt).not.toBeNull());
  await openActions();
  expect(
    await screen.findByRole("button", { name: "Unpin task" }),
  ).toBeVisible();
  expect(screen.queryByText("Export task")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Archive task" }));
  expect(await screen.findByText(/^Archived/)).toBeVisible();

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
  fireEvent.click(screen.getByRole("link", { name: "Account settings" }));
  expect(await screen.findByText("Can read and change tasks")).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Disconnect Claude" }));
  fireEvent.click(await screen.findByRole("button", { name: "Disconnect" }));
  expect(await screen.findByText(`${ORIGIN}/mcp`)).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Copy the address" }),
  ).toBeVisible();
  expect(server.calls("/api/connected-apps/app-1/disconnect")).toBe(1);
});

test("usage counts can be turned off and on, and a failure leaves them as they were", async () => {
  openBoard("/connected-apps");
  const setting = await screen.findByRole("switch", {
    name: "Count how I use EQNX",
  });
  expect(setting).toBeChecked();
  fireEvent.click(setting);
  await waitFor(() => expect(setting).toBeEnabled());
  expect(setting).not.toBeChecked();
  expect(server.usageCounted).toBe(false);

  server.failure = "offline";
  fireEvent.click(setting);
  expect(
    await screen.findByText("Couldn’t change this setting. Try again."),
  ).toBeVisible();
  expect(setting).not.toBeChecked();
});

test("deleting the account asks first, then leaves nothing of it in the browser", async () => {
  const { session } = openBoard("/connected-apps");
  const button = await screen.findByRole("button", { name: "Delete account" });
  const { queryClient } = signedIn(session);
  const confirm = async () =>
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Delete account",
      }),
    );
  fireEvent.click(button);
  expect(await screen.findByText(/This can’t be undone/)).toBeVisible();
  expect(server.calls("/api/me/delete")).toBe(0);

  server.failure = "broken";
  await confirm();
  expect(await screen.findByText(/Couldn’t delete your account/)).toBeVisible();
  expect(signedIn(session).user.id).toBe("ada");

  server.failure = null;
  fireEvent.click(button);
  await confirm();
  expect(await screen.findByRole("link", { name: "Sign in" })).toBeVisible();
  expect(queryClient.getQueryCache().getAll()).toEqual([]);
  expect(rememberedSignIn()).toBeNull();
  expect(window.location.pathname).toBe("/");
});

test("an answer named for another account is dropped, even before the session is asked", async () => {
  const { session } = openBoard();
  await screen.findByText("Ada task");
  const { source } = signedIn(session);
  const asked = server.calls("/api/me");
  await source.request("/api/tasks");
  expect(server.calls("/api/me")).toBe(asked);

  // Answered as Bob, though the session is Ada's again by the time it is asked.
  server.account = "bob";
  const release = server.hold("/api/tasks");
  const answer = expect(source.request("/api/tasks")).rejects.toThrow(
    "The signed-in account changed",
  );
  server.account = "ada";
  release();
  await answer;
  expect(signedIn(session).user.id).toBe("ada");
});

test("a server that names no account is still checked against the session", async () => {
  server.namesAccount = false;
  const { session } = openBoard();
  await screen.findByText("Ada task");
  const { source } = signedIn(session);
  server.account = "bob";
  await expect(source.request("/api/tasks")).rejects.toThrow(
    "The signed-in account changed",
  );
});

test("with no tasks a phone opens on the empty list", async () => {
  server.tasks.ada = [];
  openBoard("/");
  expect(await screen.findByText("No tasks yet")).toBeVisible();
  expect(window.location.pathname).toBe("/tasks");
});

test("a phone leads with the state, then the next step, then docs", async () => {
  server.timeline = {
    state: {
      summary: "Downloads stop when the phone locks.",
      currentState: ["<p>Detail</p>"],
      nextStep: "<p>Pick a limit</p>",
      decisions: [],
      openQuestions: [],
    },
    stateUpdatedAt: new Date(Date.now() - 4 * 60_000).toISOString(),
    stateAuthor: { tool: "claude" },
  };
  openBoard("/task/ada-task");
  const state = await screen.findByRole("heading", {
    name: "Downloads stop when the phone locks.",
  });
  expect(screen.getByText("Saved from Claude 4 minutes ago")).toBeVisible();
  const next = screen.getByText("Pick a limit");
  const docs = screen.getByRole("heading", { name: "Docs" });
  const follows = Node.DOCUMENT_POSITION_FOLLOWING;
  expect(state.compareDocumentPosition(next) & follows).toBeTruthy();
  expect(next.compareDocumentPosition(docs) & follows).toBeTruthy();
  expect(screen.queryByRole("button", { name: /re-enter/i })).toBeNull();
});

test("a phone lists the other tasks in a sheet, and choosing one closes it", async () => {
  server.tasks.ada = [cloudTask("Ada task"), cloudTask("Second task")];
  openBoard("/task/ada-task");
  fireEvent.click(await screen.findByRole("button", { name: /All tasks/ }));
  const sheet = within(await screen.findByRole("dialog", { name: "Tasks" }));
  expect(sheet.getByText("You’re here")).toBeVisible();
  expect(
    sheet.queryByRole("button", { name: /pin|archive|re-enter/i }),
  ).toBeNull();

  fireEvent.click(sheet.getByRole("link", { name: "Second task" }));
  expect(window.location.pathname).toBe("/task/second-task");
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Tasks" })).toBeNull(),
  );

  // Back is to the task, not to the sheet that was over it.
  act(() => window.history.back());
  await waitFor(() => expect(window.location.pathname).toBe("/task/ada-task"));
  await screen.findByRole("heading", { name: "Ada task" });
  expect(screen.queryByRole("dialog", { name: "Tasks" })).toBeNull();
});

test("choosing the task already open closes the sheet too", async () => {
  openBoard("/task/ada-task");
  fireEvent.click(await screen.findByRole("button", { name: /All tasks/ }));
  const sheet = within(await screen.findByRole("dialog", { name: "Tasks" }));
  fireEvent.click(sheet.getByRole("link", { name: "Ada task" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Tasks" })).toBeNull(),
  );
});

test("a doc with two versions is marked, with a prompt to combine them", async () => {
  const doc = (path: string, conflictedAt: string | null) => ({
    type: "doc" as const,
    createdAt: "2026-12-01T00:00:00.000Z",
    doc: {
      taskId: "id-ada-task",
      path,
      createdAt: "2026-12-01T00:00:00.000Z",
      conflictedAt,
    },
    sizeBytes: 12,
  });
  server.timeline = {
    items: [doc("limits.md", "2026-12-02T00:00:00.000Z"), doc("plan.md", null)],
  };
  openBoard("/task/ada-task");
  expect(await screen.findByText("limits.md has two versions.")).toBeVisible();
  expect(screen.getAllByText("2 versions")).toHaveLength(1);
  expect(
    screen.getByRole("button", { name: "Copy a prompt for your agent" }),
  ).toHaveAttribute("title", expect.stringContaining("limits.md"));
});

test("an archive that didn't reach the server says so", async () => {
  openBoard("/task/ada-task");
  fireEvent.click(await screen.findByRole("button", { name: "More actions" }));
  server.failure = "broken";
  fireEvent.click(await screen.findByRole("button", { name: "Archive task" }));
  expect(await screen.findByText(/Couldn’t save that change/)).toBeVisible();
});

test("closing the page sends an archive still waiting, naming its account", async () => {
  vi.stubGlobal("matchMedia", (media: string) => ({
    media,
    matches: media === "(min-width: 768px)",
    addEventListener() {},
    removeEventListener() {},
  }));
  openBoard("/tasks");
  fireEvent.click(
    await screen.findByRole("button", { name: "Archive Ada task" }),
  );
  fireEvent(window, new Event("pagehide"));
  await waitFor(() =>
    expect(server.calls("/api/tasks/ada-task/archive")).toBe(1),
  );
  const [, init] = server.fetch.mock.calls.find(([url]) =>
    String(url).endsWith("/archive"),
  )!;
  expect(new Headers(init?.headers).get("X-Eqnx-Account")).toBe("ada");
});

test("docs and the state say who last changed them", async () => {
  const at = "2026-12-01T00:00:00.000Z";
  const doc = (
    path: string,
    kind: "machine" | "chat" | "board",
    label: string,
  ) => ({
    type: "doc" as const,
    createdAt: at,
    doc: {
      taskId: "id-ada-task",
      path,
      createdAt: at,
      changedBy: { kind, label },
    },
    sizeBytes: 12,
  });
  server.timeline = {
    items: [
      doc("plan.md", "chat", "Claude"),
      doc("costs.md", "chat", "ChatGPT"),
      doc("limits.md", "machine", "Ada’s Mac"),
    ],
    state: {
      summary: "Halfway.",
      currentState: [],
      decisions: [],
      openQuestions: [],
      changedBy: { kind: "chat", label: "Claude" },
    },
    stateUpdatedAt: new Date(Date.now() - 4 * 60_000).toISOString(),
  };
  openBoard("/task/ada-task");
  expect(
    await screen.findByText("Saved from Claude 4 minutes ago"),
  ).toBeVisible();
  for (const label of [
    "Last changed by Claude",
    "Last changed by ChatGPT",
    "Last changed on Ada’s Mac",
  ]) {
    expect(screen.getByRole("img", { name: label })).toBeVisible();
  }
});

test("a task that fails to load offers one way to try again", async () => {
  server.held.set("/api/tasks/ada-task/timeline", Promise.reject(new Error()));
  openBoard("/task/ada-task");
  expect(await screen.findByText(/Couldn’t load this task/)).toBeVisible();
  expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(1);
});

/** The desktop bar, rather than the phone's header. */
function onDesktop() {
  vi.stubGlobal("matchMedia", (media: string) => ({
    media,
    matches: media === "(min-width: 768px)",
    addEventListener() {},
    removeEventListener() {},
  }));
}

test("the account menu offers three things and no more", async () => {
  openBoard();
  await openMenu();
  const menu = screen.getByRole("dialog", { name: "Account" });
  expect(
    [...menu.querySelectorAll("a, button")].map((item) => item.textContent),
  ).toEqual(["Account settings", "About EQNX", "Privacy", "Sign out"]);
});

test("the bar links to a doc with two versions, until refreshing fails", async () => {
  onDesktop();
  const at = "2026-12-01T00:00:00.000Z";
  server.timeline = {
    items: [
      {
        type: "doc",
        createdAt: at,
        doc: {
          taskId: "id-ada-task",
          path: "notes/limits.md",
          createdAt: at,
          conflictedAt: at,
        },
        sizeBytes: 12,
      },
    ],
  };
  const { session } = openBoard("/task/ada-task");
  expect(
    await screen.findByRole("link", { name: "limits.md has two versions" }),
  ).toHaveAttribute("href", "/task/ada-task/docs/notes%2Flimits.md");
  const bar = screen.getByTestId("top-bar");

  server.failure = "offline";
  await act(async () => {
    await signedIn(session).queryClient.refetchQueries({ type: "active" });
  });
  expect(await within(bar).findByText("Couldn’t refresh")).toBeVisible();
  expect(within(bar).getByRole("button", { name: "Try again" })).toBeVisible();
});
