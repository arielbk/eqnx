// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  render,
  screen,
  waitFor,
  waitForElementToBeRemoved,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import {
  type LoginAttemptView,
  type SyncStatusResponse,
} from "@trace/core/browser";
import { SameOriginTraceSource, TraceDataSourceProvider, type TraceDataSource } from "../lib/trace-data-source.ts";
import { AccountMenu } from "./AccountMenu.tsx";

const NOW = new Date("2026-07-10T16:05:00.000Z");

const SIGNED_OUT: SyncStatusResponse = {
  state: "logged-out",
  serverConfigured: true,
  autoSync: true,
};

/** What `GET /api/sync/status` reports once a login has run to completion. */
const SIGNED_IN: SyncStatusResponse = {
  state: "never-synced",
  identity: "The Octocat",
  autoSync: true,
};

const WAITING: LoginAttemptView = {
  attemptId: "attempt-1",
  state: "waiting-for-approval",
  provider: "github",
  verificationUrl: "https://auth.test/device?user_code=ABCD-EFGH",
  userCode: "ABCD-EFGH",
};

/** States the serving process considers over, so no longer outstanding. */
const SETTLED_STATES: ReadonlySet<LoginAttemptView["state"]> = new Set([
  "complete",
  "failed",
  "expired",
  "cancelled",
]);

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

type LocalAuthFake = {
  fetch: ReturnType<typeof vi.fn>;
  calls: string[];
  /** Bodies of the requests the board sent, in order. */
  bodies: unknown[];
};

/**
 * A stand-in for the serving process's `/api/local-auth` endpoints: `started`
 * is what `POST /login` answers with, `polled` is what the board then sees
 * while it watches the attempt. Acknowledgement and cancellation move the
 * polled view on, exactly as the local service does.
 */
function localAuthServer(options: {
  status?: SyncStatusResponse;
  started?: LoginAttemptView;
  polled?: LoginAttemptView;
  /** How `POST /logout` refuses, for hosts that serve no auth routes at all. */
  logoutFailure?: { status: number; body: string };
  /** Serve `polled` as the machine's outstanding login from the outset, as a
   * serving process does when an earlier popover walked away from one. */
  outstanding?: boolean;
  /** Forget every attempt from now on, the way a restarted `eqnx serve` has:
   * attempts live in that process's memory, so it answers 404. */
  restart?: () => void;
}): LocalAuthFake {
  const started = options.started ?? WAITING;
  let polled = options.polled ?? started;
  // The serving process only holds a login once one has been started through
  // it — which `outstanding` short-circuits for a board that opens onto an
  // attempt no popover of its own began.
  let live = options.outstanding ?? false;
  const calls: string[] = [];
  const bodies: unknown[] = [];
  let forgotten = false;
  let signedOut = false;
  options.restart = () => {
    forgotten = true;
  };
  const fetch = vi
    .fn()
    .mockImplementation(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (init?.body) bodies.push(JSON.parse(String(init.body)));
      if (forgotten && url.startsWith("/api/local-auth/login/")) {
        // `current` answers `null`; a named attempt is simply not found.
        return url.endsWith("/current")
          ? jsonResponse(null)
          : new Response("", { status: 404 });
      }
      if (url === "/api/sync/status") {
        if (signedOut) return jsonResponse(SIGNED_OUT);
        // A completed login is what turns this machine signed-in, exactly as
        // the serving process reports it once credentials are stored.
        if (polled.state === "complete") return jsonResponse(SIGNED_IN);
        return jsonResponse(options.status ?? SIGNED_OUT);
      }
      if (url === "/api/local-auth/login") {
        live = true;
        return jsonResponse(started);
      }
      if (url === "/api/local-auth/login/current") {
        return jsonResponse(live && !SETTLED_STATES.has(polled.state) ? polled : null);
      }
      if (url === "/api/local-auth/logout") {
        const { logoutFailure } = options;
        if (!logoutFailure) signedOut = true;
        return logoutFailure
          ? new Response(logoutFailure.body, { status: logoutFailure.status })
          : jsonResponse({ ok: true });
      }
      if (url.endsWith("/cancel")) {
        polled = { ...polled, state: "cancelled" };
        return jsonResponse(polled);
      }
      if (url.startsWith("/api/local-auth/login/")) return jsonResponse(polled);
      return jsonResponse({});
    });
  return { fetch, calls, bodies };
}

/** Render the menu over a scripted local-auth server, with `window.open` stubbed. */
function renderWithLocalAuth(server: LocalAuthFake, source: TraceDataSource = new SameOriginTraceSource()): { opened: string[] } {
  const opened: string[] = [];
  vi.stubGlobal("fetch", server.fetch);
  vi.stubGlobal(
    "open",
    vi.fn((url: string) => {
      opened.push(url);
      return null;
    }),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <TraceDataSourceProvider source={source}>
        <AccountMenu now={NOW} />
      </TraceDataSourceProvider>
    </QueryClientProvider>,
  );
  return { opened };
}

beforeAll(() => {
  // No stylesheet here, and without a duration the exit is skipped.
  document.documentElement.style.setProperty("--dropdown-close-dur", "150ms");
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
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

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  cleanup();
});

/** Render the menu over a stubbed `GET /api/sync/status` payload. */
function renderMenu(
  status: SyncStatusResponse,
  variant?: "default" | "bare",
) {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify(status), { status: 200 })),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <AccountMenu now={NOW} variant={variant} />
    </QueryClientProvider>,
  );
}

/** The account trigger, once the first status has resolved. */
function findTrigger(): Promise<HTMLElement> {
  return screen.findByRole("button", { name: /account/i });
}

test("the trigger names the account and the sync state behind it", async () => {
  renderMenu({
    state: "synced",
    identity: "The Octocat",
    lastSyncedAt: "2026-07-10T16:03:00.000Z",
    autoSync: true,
  });

  // The control is there from the first paint; the state joins its name once
  // the local status resolves.
  expect(screen.getByRole("button", { name: "Account" })).toBeInTheDocument();
  expect(
    await screen.findByRole("button", { name: "Account — last synced 2m ago" }),
  ).toBeInTheDocument();
});

test("the popover shows the identity, AutoSync mode, and last sync time", async () => {
  const user = userEvent.setup();
  renderMenu({
    state: "synced",
    identity: "The Octocat",
    lastSyncedAt: "2026-07-10T16:03:00.000Z",
    autoSync: true,
  });

  await user.click(await findTrigger());

  const menu = await screen.findByRole("dialog", { name: /account/i });
  expect(menu).toHaveTextContent("The Octocat");
  expect(menu).toHaveTextContent("Last synced 2m ago");
  expect(menu).toHaveTextContent(/AutoSync\s*On/);
  // EQNX cannot know whether another machine has unpublished changes.
  expect(menu).not.toHaveTextContent(/up to date/i);
});

test("a name-and-address identity is split so neither line has to wrap", async () => {
  const user = userEvent.setup();
  renderMenu({
    state: "synced",
    identity: "The Octocat <octocat@github.com>",
    lastSyncedAt: "2026-07-10T16:03:00.000Z",
    autoSync: true,
  });

  await user.click(await findTrigger());

  const menu = await screen.findByRole("dialog", { name: /account/i });
  // The recorded identity is `name <email>`; the popover leads on the name and
  // demotes the address rather than rendering the bracketed string verbatim.
  expect(menu).toHaveTextContent("The Octocat");
  expect(menu).toHaveTextContent("octocat@github.com");
  expect(menu).not.toHaveTextContent("<octocat@github.com>");
});

test("an identity that is only an address still leads the popover", async () => {
  const user = userEvent.setup();
  renderMenu({
    state: "synced",
    identity: "<octocat@github.com>",
    lastSyncedAt: "2026-07-10T16:03:00.000Z",
    autoSync: true,
  });

  await user.click(await findTrigger());

  const menu = await screen.findByRole("dialog", { name: /account/i });
  expect(menu).toHaveTextContent("octocat@github.com");
  expect(menu).not.toHaveTextContent("Not signed in");
});

test("a machine at rest after a successful sync carries no badge", async () => {
  const user = userEvent.setup();
  renderMenu({
    state: "synced",
    identity: "The Octocat",
    lastSyncedAt: "2026-07-10T16:00:00.000Z",
    autoSync: true,
  });

  const trigger = await screen.findByRole("button", {
    name: "Account — last synced 5m ago",
  });
  // Success is the resting state: a permanent dot for it is noise, and the
  // popover still says when the last sync landed.
  expect(trigger.querySelector("[data-sync-indicator]")).toBeNull();

  await user.click(trigger);
  const menu = await screen.findByRole("dialog", { name: /account/i });
  expect(menu).toHaveTextContent("Last synced 5m ago");
});

test("a run in flight shows a spinner and keeps the last successful sync visible", async () => {
  const user = userEvent.setup();
  renderMenu({
    state: "syncing",
    identity: "The Octocat",
    startedAt: "2026-07-10T16:04:55.000Z",
    lastSyncedAt: "2026-07-10T16:00:00.000Z",
    autoSync: true,
  });

  const trigger = await screen.findByRole("button", {
    name: "Account — syncing",
  });
  expect(trigger.querySelector("[data-sync-indicator='syncing']")).toBeTruthy();

  await user.click(trigger);
  const menu = await screen.findByRole("dialog", { name: /account/i });
  expect(menu).toHaveTextContent("Syncing…");
  expect(menu).toHaveTextContent("Last synced 5m ago");
});

test("a failure warns on the trigger and explains itself with the last success", async () => {
  const user = userEvent.setup();
  renderMenu({
    state: "failed",
    identity: "The Octocat",
    lastError: "server returned 500",
    lastSyncedAt: "2026-07-10T16:00:00.000Z",
    autoSync: true,
  });

  const trigger = await screen.findByRole("button", {
    name: "Account — sync failed",
  });
  expect(trigger.querySelector("[data-sync-indicator='failed']")).toBeTruthy();

  await user.click(trigger);
  const menu = await screen.findByRole("dialog", { name: /account/i });
  expect(menu).toHaveTextContent("Last sync failed.");
  expect(menu).toHaveTextContent("server returned 500");
  // How stale the local state is still matters after a failure.
  expect(menu).toHaveTextContent("Last synced 5m ago");
});

test("manual mode is reported as read-only state, with no way to sync or switch", async () => {
  const user = userEvent.setup();
  renderMenu({
    state: "never-synced",
    identity: "The Octocat",
    autoSync: false,
  });

  await user.click(
    await screen.findByRole("button", { name: "Account — sync paused" }),
  );

  const menu = await screen.findByRole("dialog", { name: /account/i });
  expect(menu).toHaveTextContent("Off — manual sync only");
  // AutoSync is a machine-local CLI setting, and on-demand sync is `eqnx sync`.
  // Signing out is the one action the menu carries; changing synchronization
  // is not, so there is no toggle and no field beside it.
  expect(menu.querySelectorAll("input, [role='switch']")).toHaveLength(0);
  expect(
    // The theme switch's radios are display preferences, not sync actions.
    [...menu.querySelectorAll("button:not([role='radio'])")].map(
      (el) => el.textContent,
    ),
  ).toEqual(["Sign out"]);
  expect(menu).not.toHaveTextContent(/sync now/i);
  expect(menu).not.toHaveTextContent(/autosync.*(on|off)\s*$/i);
  expect(
    screen.queryByRole("button", { name: /sync now|autosync/i }),
  ).not.toBeInTheDocument();
});

test("a signed-out machine offers board login and carries no sync badge", async () => {
  const user = userEvent.setup();
  renderMenu({ state: "logged-out", serverConfigured: true, autoSync: true });

  const trigger = await screen.findByRole("button", {
    name: "Account — not signed in",
  });
  expect(trigger.querySelector("[data-sync-indicator]")).toBeNull();

  await user.click(trigger);
  const menu = await screen.findByRole("dialog", { name: /account/i });
  expect(menu).toHaveTextContent("Not signed in");
  expect(
    await screen.findByRole("button", { name: /sign in with github/i }),
  ).toBeInTheDocument();
});

test("signing in with Google starts the same local flow under the Google provider", async () => {
  const user = userEvent.setup();
  const server = localAuthServer({
    started: { ...WAITING, provider: "google" },
  });
  const { opened } = renderWithLocalAuth(server);

  await user.click(await screen.findByRole("button", { name: /account/i }));
  await user.click(await screen.findByRole("button", { name: /sign in with google/i }));

  // Same machine-local device workflow as GitHub — only the provider differs.
  expect(server.bodies).toContainEqual({ provider: "google" });
  expect(opened).toEqual(["https://auth.test/device?user_code=ABCD-EFGH"]);
  expect(await screen.findByTestId("login-progress")).toHaveTextContent(
    /waiting for approval/i,
  );
});

test("retrying a settled Google sign-in stays on Google", async () => {
  const user = userEvent.setup();
  const server = localAuthServer({
    started: { ...WAITING, provider: "google" },
    polled: { ...WAITING, provider: "google", state: "expired" },
  });
  renderWithLocalAuth(server);

  await user.click(await screen.findByRole("button", { name: /account/i }));
  await user.click(await screen.findByRole("button", { name: /sign in with google/i }));
  await screen.findByTestId("login-outcome");

  await user.click(screen.getByRole("button", { name: /try again/i }));

  // The retry must not silently fall back to the default provider.
  await waitFor(() =>
    expect(
      server.bodies.filter(
        (body) => JSON.stringify(body) === JSON.stringify({ provider: "google" }),
      ),
    ).toHaveLength(2),
  );
});

test("a machine with no sync server says Cloud Sync is unavailable rather than offering it", async () => {
  const user = userEvent.setup();
  renderMenu({ state: "logged-out", serverConfigured: false, autoSync: true });

  await user.click(
    await screen.findByRole("button", {
      name: "Account — Cloud Sync not configured",
    }),
  );

  const menu = await screen.findByRole("dialog", { name: /account/i });
  expect(menu).toHaveTextContent(
    "Cloud Sync is not configured on this machine.",
  );
  // A second machine is where this state is met most: the fix belongs on
  // screen, not in the docs the user would have to go and find.
  expect(menu).toHaveTextContent("eqnx config set server-url");
  expect(menu).not.toHaveTextContent("eqnx login");
});

test("the menu ends with a theme switch that changes the board theme", async () => {
  const user = userEvent.setup();
  localStorage.removeItem("trace.theme");
  document.documentElement.dataset.theme = "light";
  renderMenu({ state: "logged-out", serverConfigured: true, autoSync: true });

  await user.click(await findTrigger());
  const menu = await screen.findByRole("dialog", { name: /account/i });
  const group = within(menu).getByRole("radiogroup", { name: "Theme" });
  expect(within(group).getByRole("radio", { name: "System" })).toBeChecked();

  await user.click(within(group).getByRole("radio", { name: "Dark" }));
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(localStorage.getItem("trace.theme")).toBe("dark");

  await user.click(within(group).getByRole("radio", { name: "System" }));
  expect(localStorage.getItem("trace.theme")).toBeNull();
  expect(document.documentElement.dataset.theme).toBe("light");
});

test("the bare variant renders a borderless trigger that keeps the sync badge", async () => {
  renderMenu(
    {
      state: "failed",
      identity: "The Octocat",
      lastError: "server returned 500",
      lastSyncedAt: "2026-07-10T16:03:00.000Z",
      autoSync: true,
    },
    "bare",
  );
  const trigger = await screen.findByRole("button", { name: /account/i });
  expect(trigger).toHaveClass("size-7", "border-0", "bg-transparent", "text-subtle");
  expect(trigger).not.toHaveClass("rounded-full");
  await waitFor(() =>
    expect(trigger.querySelector('[data-sync-indicator="failed"]')).not.toBeNull(),
  );
});

test("the menu opens from the keyboard and Escape returns focus to the trigger", async () => {
  const user = userEvent.setup();
  renderMenu({
    state: "synced",
    identity: "The Octocat",
    lastSyncedAt: "2026-07-10T16:03:00.000Z",
    autoSync: true,
  });

  const trigger = await screen.findByRole("button", { name: /account/i });
  trigger.focus();
  await user.keyboard("{Enter}");

  const menu = await screen.findByRole("dialog", { name: /account/i });
  expect(menu).toBeInTheDocument();

  await user.keyboard("{Escape}");
  // The popover animates out like the board's other dropdowns, so it stays
  // mounted in its closing state until the exit transition has run.
  expect(await screen.findByRole("dialog", { name: /account/i })).toHaveClass(
    "is-closing",
  );
  await waitForElementToBeRemoved(() =>
    screen.queryByRole("dialog", { name: /account/i }),
  );
  expect(trigger).toHaveFocus();
});

test("the spinner is animated by a class the stylesheet silences under reduced motion", async () => {
  renderMenu({
    state: "syncing",
    startedAt: "2026-07-10T16:04:55.000Z",
    autoSync: true,
  });

  const trigger = await screen.findByRole("button", {
    name: "Account — syncing",
  });
  const spinner = trigger.querySelector("[data-sync-indicator='syncing'] svg");
  // The board opts out of motion in CSS rather than per component; the
  // stylesheet silences this class (see styles.test.ts).
  expect(spinner).toHaveClass("t-sync-spinner");
});

test("the in-flight spinner reads in the accent rather than inheriting the trigger", async () => {
  renderMenu({
    state: "syncing",
    startedAt: "2026-07-10T16:04:55.000Z",
    autoSync: true,
  });

  const trigger = await screen.findByRole("button", {
    name: "Account — syncing",
  });
  // The trigger's own text colour swaps on hover, so the badge has to name its
  // colour: a run in flight is the accent, at rest and on hover alike.
  expect(
    trigger.querySelector("[data-sync-indicator='syncing'] svg"),
  ).toHaveClass("text-accent");
});

test("signing in with GitHub opens the hosted approval page and watches the attempt", async () => {
  const user = userEvent.setup();
  const server = localAuthServer({});
  const { opened } = renderWithLocalAuth(server);

  await user.click(await screen.findByRole("button", { name: /account/i }));
  await user.click(
    await screen.findByRole("button", { name: /sign in with github/i }),
  );

  // The approval page is a separate tab so the local process keeps ownership of
  // the credentials it is about to receive.
  expect(opened).toEqual(["https://auth.test/device?user_code=ABCD-EFGH"]);
  expect(server.bodies).toContainEqual({ provider: "github" });

  const menu = await screen.findByRole("dialog", { name: /account/i });
  expect(menu).toHaveTextContent(/waiting for approval/i);
  expect(menu).toHaveTextContent("ABCD-EFGH");
  expect(server.calls).toContain("GET /api/local-auth/login/attempt-1");
});

test("a reloaded board picks up the login already in flight rather than offering another", async () => {
  const user = userEvent.setup();
  // A tab reloaded mid-login has no memory of the attempt, but the serving
  // process it reloaded against is still holding one.
  const server = localAuthServer({ outstanding: true });
  renderWithLocalAuth(server);

  await user.click(await screen.findByRole("button", { name: /account/i }));

  const menu = await screen.findByRole("dialog", { name: /account/i });
  expect(await screen.findByTestId("login-progress")).toHaveAttribute(
    "data-login-state",
    "waiting-for-approval",
  );
  expect(menu).toHaveTextContent("ABCD-EFGH");
  // Starting a second device approval here is the mistake this prevents.
  expect(menu).not.toHaveTextContent(/sign in with github/i);
});

test("an expired attempt explains itself and can be started again", async () => {
  const user = userEvent.setup();
  const server = localAuthServer({
    polled: {
      ...WAITING,
      state: "expired",
      error: "The sign-in request expired before it was approved.",
    },
  });
  renderWithLocalAuth(server);

  await user.click(await screen.findByRole("button", { name: /account/i }));
  await user.click(
    await screen.findByRole("button", { name: /sign in with github/i }),
  );

  expect(await screen.findByTestId("login-outcome")).toHaveTextContent(
    "The sign-in request expired before it was approved.",
  );

  await user.click(screen.getByRole("button", { name: /try again/i }));

  expect(
    server.calls.filter((call) => call === "POST /api/local-auth/login"),
  ).toHaveLength(2);
});

test("cancelling a sign-in is an explicit action that settles the attempt", async () => {
  const user = userEvent.setup();
  const server = localAuthServer({});
  renderWithLocalAuth(server);

  await user.click(await screen.findByRole("button", { name: /account/i }));
  await user.click(
    await screen.findByRole("button", { name: /sign in with github/i }),
  );
  await screen.findByText(/waiting for approval/i);

  await user.click(screen.getByRole("button", { name: /cancel sign-in/i }));

  expect(server.calls).toContain("POST /api/local-auth/login/attempt-1/cancel");
  expect(await screen.findByTestId("login-outcome")).toHaveTextContent(
    /cancelled/i,
  );
});

test("a signed-in machine can be signed out from the menu", async () => {
  const user = userEvent.setup();
  const server = localAuthServer({
    status: {
      state: "synced",
      identity: "The Octocat",
      lastSyncedAt: "2026-07-10T16:03:00.000Z",
      autoSync: true,
    },
  });
  renderWithLocalAuth(server);

  await user.click(await screen.findByRole("button", { name: /account/i }));
  await user.click(await screen.findByRole("button", { name: /sign out/i }));

  await waitFor(() =>
    expect(server.calls).toContain("POST /api/local-auth/logout"),
  );
  expect(await screen.findByRole("button", { name: /sign in with github/i })).toBeEnabled();
  expect(screen.getByText("Local connection")).toBeVisible();
  expect(screen.getByText(/This board shows work stored on this Mac/)).toBeVisible();
});

// A host that serves the board without the `/api/local-auth` routes — the Vite
// dev server — answers the logout with a 404, and the machine stays signed in.
// The menu has to report that rather than swallow it, or the button looks dead.
test("a refused sign-out is reported instead of silently doing nothing", async () => {
  const user = userEvent.setup();
  const server = localAuthServer({
    status: {
      state: "synced",
      identity: "The Octocat",
      lastSyncedAt: "2026-07-10T16:03:00.000Z",
      autoSync: true,
    },
    logoutFailure: { status: 404, body: "" },
  });
  renderWithLocalAuth(server);

  await user.click(await screen.findByRole("button", { name: /account/i }));
  await user.click(await screen.findByRole("button", { name: /sign out/i }));

  expect(await screen.findByTestId("logout-error")).toHaveTextContent(/404/);
  // Still offered, so the user can try again once the host can serve it.
  expect(screen.getByRole("button", { name: /sign out/i })).toBeEnabled();
});

test("a login the machine has forgotten is reported, not polled forever", async () => {
  const restarted: { go?: () => void } = {};
  const server = localAuthServer({
    get restart() {
      return restarted.go;
    },
    set restart(go) {
      restarted.go = go;
    },
  });
  // The board learns an attempt is gone by polling, so the clock is what moves
  // this test forward — and it has to be this test's clock from the outset,
  // since the poll is scheduled the moment the attempt is adopted.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  const poll = () => vi.advanceTimersByTimeAsync(3_000);

  renderWithLocalAuth(server);
  await user.click(await screen.findByRole("button", { name: /account/i }));
  await user.click(
    await screen.findByRole("button", { name: /sign in with github/i }),
  );
  await screen.findByText("ABCD-EFGH");

  // `eqnx serve` restarts. Attempts live in that process's memory, so the one
  // this popover is watching is simply gone — and the board was still showing
  // its code, against a machine that was no longer waiting for it.
  restarted.go?.();
  await poll();

  expect(await screen.findByTestId("login-outcome")).toHaveTextContent(
    /interrupted/i,
  );
  expect(screen.queryByText("ABCD-EFGH")).not.toBeInTheDocument();

  // And it stopped asking: a machine that has forgotten an attempt will not
  // remember it on the next poll, and a board still polling one is a board
  // waiting for something that cannot happen.
  const asked = () =>
    server.calls.filter((call) =>
      call.startsWith("GET /api/local-auth/login/attempt-1"),
    ).length;
  const settled = asked();
  await poll();
  await poll();
  expect(asked()).toBe(settled);

  // The way out is one the user can act on.
  await user.click(screen.getByRole("button", { name: /try again/i }));
  expect(
    server.calls.filter((call) => call === "POST /api/local-auth/login"),
  ).toHaveLength(2);
});


