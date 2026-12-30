import type { QueryClient } from "@tanstack/react-query";
import { createContext, useContext, useSyncExternalStore } from "react";
import { readPreference, savePreference } from "./board-preferences.ts";
import { createQueryClient } from "./query-client.ts";
import {
  requiredCapability,
  UnsupportedOperationError,
  type TraceDataSource,
  type TraceDataSourceCapabilities,
} from "./trace-data-source.ts";

export type CloudUser = {
  id: string;
  name: string;
  email: string;
  /** Off unless the server says so, so not knowing never counts anyone. */
  usageCounted: boolean;
};

/** What the sync server says about who this browser is signed in as. */
type CloudIdentity =
  | { kind: "user"; user: CloudUser }
  | { kind: "signed-out" }
  | { kind: "not-open" }
  | { kind: "unavailable"; reason: "network" | "server" };

export type CloudSessionState =
  | { status: "loading" }
  | { status: "signed-out" }
  | { status: "not-open" }
  | { status: "unavailable"; reason: "network" | "server"; checking: boolean }
  | {
      status: "signed-in";
      user: CloudUser;
      source: CloudTraceSource;
      queryClient: QueryClient;
    };

type SessionMessage = { type: "signed-out" } | { type: "account"; id: string };

const CHANNEL = "eqnx.cloud-session";
const SIGNED_IN_KEY = "eqnx.signedIn";
const ACCOUNT_HEADER = "x-eqnx-account";
const REQUEST_TIMEOUT_MS = 20_000;
const REFRESH_INTERVAL_MS = 30_000;

const CLOUD_CAPABILITIES: TraceDataSourceCapabilities = {
  taskDetails: true,
  taskMutations: true,
  docEdits: false,
  taskExports: false,
  account: false,
  accountSignOut: false,
  sync: false,
  archiveSuggestions: false,
  connectedApps: true,
};

/** The answer belongs to an account this tab is no longer showing. */
export class AccountChangedError extends Error {
  constructor() {
    super("The signed-in account changed");
    this.name = "AccountChangedError";
  }
}

/**
 * One account's view of the sync server. It is made when that account signs in
 * and closed when it leaves, which aborts whatever it still had in flight, so a
 * late answer can never reach the next account.
 */
export class CloudTraceSource implements TraceDataSource {
  readonly key: string;
  readonly capabilities = CLOUD_CAPABILITIES;
  readonly remote = true;
  readonly refreshIntervalMs = REFRESH_INTERVAL_MS;
  readonly #session: CloudSession;
  readonly #accountId: string;
  readonly #closed = new AbortController();

  constructor(session: CloudSession, accountId: string) {
    this.#session = session;
    this.#accountId = accountId;
    this.key = `cloud:${session.origin}:${accountId}`;
  }

  /**
   * The session cookie is shared by every tab, so another tab can switch
   * accounts underneath this one. The server names the account each answer
   * belongs to, and one for anybody else is dropped. Where it names nobody, as
   * when refusing, the session is asked instead. A write can't be taken back, so
   * it names this account, and the server refuses it for anybody else.
   */
  async request(path: string, init?: RequestInit): Promise<Response> {
    const capability = requiredCapability(path);
    if (capability && !this.capabilities[capability]) {
      throw new UnsupportedOperationError(capability);
    }
    this.#assertOpen();
    const write = (init?.method ?? "GET") !== "GET";
    const response = await cloudFetch(
      this.#session.origin,
      path,
      write ? forAccount(this.#accountId, init) : init,
      this.#closed.signal,
    );
    this.#assertOpen();
    if (write && (await isAccountChanged(response))) {
      await this.#session.check();
      throw new AccountChangedError();
    }
    const owner = response.headers.get(ACCOUNT_HEADER);
    if (owner === this.#accountId) return response;
    this.#assertMine(await this.#session.check());
    // The session is this account's again, but the answer still isn't.
    if (owner) throw new AccountChangedError();
    return response;
  }

  close(): void {
    this.#closed.abort();
  }

  #assertOpen(): void {
    if (this.#closed.signal.aborted) throw new AccountChangedError();
  }

  #assertMine(identity: CloudIdentity): void {
    this.#assertOpen();
    if (identity.kind === "unavailable") {
      throw new Error("Couldn’t reach the sync server");
    }
    if (identity.kind !== "user" || identity.user.id !== this.#accountId) {
      throw new AccountChangedError();
    }
  }
}

/**
 * Stands in while the server is asked who is signed in, for a browser that was
 * signed in when last seen. It asks for nothing, so the board shows its
 * outline. Null when nobody was.
 */
export function returningSource(origin: string): TraceDataSource | null {
  if (!readPreference(SIGNED_IN_KEY)) return null;
  return {
    key: `cloud:${origin}`,
    capabilities: CLOUD_CAPABILITIES,
    remote: true,
    request: () => new Promise<Response>(() => {}),
  };
}

/**
 * Who this browser is signed in as, and everything held on their behalf. Only
 * the server's answer to `/api/me` signs an account in or out; a failure to
 * reach it never does.
 */
export class CloudSession {
  readonly origin: string;
  #state: CloudSessionState = { status: "loading" };
  readonly #listeners = new Set<() => void>();
  #channel: BroadcastChannel | null = null;
  #pending: Promise<CloudIdentity> | null = null;
  // Answers can arrive out of order; one older than the last applied is ignored.
  #sent = 0;
  #applied = 0;

  constructor(origin: string) {
    this.origin = origin;
  }

  readonly getState = (): CloudSessionState => this.#state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Watch this browser's session until the returned function is called. */
  start(): () => void {
    const channel = new BroadcastChannel(CHANNEL);
    this.#channel = channel;
    channel.onmessage = (event: MessageEvent<SessionMessage>) =>
      this.#hear(event.data);
    const onReturn = () => void this.refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") onReturn();
    };
    window.addEventListener("focus", onReturn);
    window.addEventListener("online", onReturn);
    window.addEventListener("pageshow", onReturn);
    document.addEventListener("visibilitychange", onVisible);
    void this.check();
    return () => {
      channel.close();
      if (this.#channel === channel) this.#channel = null;
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("online", onReturn);
      window.removeEventListener("pageshow", onReturn);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }

  /** Ask who is signed in. Calls made in the same tick share one request. */
  check(): Promise<CloudIdentity> {
    if (this.#pending) return this.#pending;
    const order = ++this.#sent;
    const pending = fetchIdentity(this.origin).then((identity) => {
      if (order > this.#applied) {
        this.#applied = order;
        this.#apply(identity);
      }
      return identity;
    });
    this.#pending = pending;
    setTimeout(() => {
      if (this.#pending === pending) this.#pending = null;
    }, 0);
    return pending;
  }

  /** Check the session, and refetch what the open page shows. */
  async refresh(): Promise<void> {
    const state = this.#state;
    await Promise.all([
      this.check(),
      state.status === "signed-in"
        ? state.queryClient.refetchQueries(
            { type: "active", stale: true },
            { cancelRefetch: false },
          )
        : null,
    ]);
  }

  /** The viewer asked to try again after a failure. */
  async retry(): Promise<void> {
    if (this.#state.status === "unavailable") {
      this.#set({ ...this.#state, checking: true });
    }
    await this.check();
  }

  get signInUrl(): string {
    const { origin, pathname, search } = window.location;
    const url = new URL("/sign-in", this.origin);
    url.searchParams.set("return_to", `${origin}${pathname}${search}`);
    return url.href;
  }

  /** Rejects, leaving the account signed in, when the server did not agree. */
  async signOut(): Promise<void> {
    const state = this.#state;
    const init = { method: "POST" };
    const response = await cloudFetch(
      this.origin,
      "/api/auth/sign-out",
      state.status === "signed-in" ? forAccount(state.user.id, init) : init,
    );
    if (await isAccountChanged(response)) {
      // Only the account this page showed was asked to leave, and it has.
      await this.check();
      return;
    }
    if (!response.ok && response.status !== 401) {
      throw new Error(`Sign out failed: ${response.status}`);
    }
    // Checks sent before this still describe the account that just left.
    this.#applied = ++this.#sent;
    this.#pending = null;
    this.#forgetPlace();
    this.#leave({ status: "signed-out" });
    this.#tell({ type: "signed-out" });
  }

  async setUsageCounted(counted: boolean): Promise<void> {
    await this.#change("/api/me/usage", { counted });
    await this.check();
  }

  /** Deletes the account on the server, then leaves it here as signing out does. */
  async deleteAccount(): Promise<void> {
    await this.#change("/api/me/delete");
    // Clears the cookies. The account is gone whether or not this works.
    await this.signOut().catch(() => this.check());
  }

  async #change(path: string, body?: object): Promise<void> {
    if (this.#state.status !== "signed-in") throw new AccountChangedError();
    const response = await this.#state.source.request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
    if (!response.ok) throw new Error(`${path} failed: ${response.status}`);
  }

  #apply(identity: CloudIdentity): void {
    const state = this.#state;
    if (identity.kind === "user") {
      this.#enter(identity.user);
    } else if (identity.kind === "unavailable") {
      // What is already on screen is still this account's; it is only aging.
      if (state.status === "signed-in") return;
      this.#set({
        status: "unavailable",
        reason: identity.reason,
        checking: false,
      });
    } else if (state.status !== identity.kind) {
      const left = state.status === "signed-in";
      this.#leave({ status: identity.kind });
      if (left) this.#tell({ type: "signed-out" });
    }
  }

  #enter(user: CloudUser): void {
    const state = this.#state;
    if (state.status === "signed-in" && state.user.id === user.id) {
      if (
        state.user.name !== user.name ||
        state.user.email !== user.email ||
        state.user.usageCounted !== user.usageCounted
      ) {
        this.#set({ ...state, user });
      }
      return;
    }
    if (state.status === "signed-in") this.#forgetPlace();
    const source = new CloudTraceSource(this, user.id);
    this.#leave({
      status: "signed-in",
      user,
      source,
      queryClient: createQueryClient({
        // Report being offline instead of waiting silently for a network.
        networkMode: "always",
      }),
    });
    this.#tell({ type: "account", id: user.id });
  }

  /** Move to `next`, dropping everything held for the account before it. */
  #leave(next: CloudSessionState): void {
    const previous = this.#state;
    if (previous.status === "signed-in") previous.source.close();
    this.#set(next);
    if (previous.status === "signed-in") {
      void previous.queryClient.cancelQueries();
      previous.queryClient.clear();
    }
    saveSignedIn(next.status === "signed-in");
  }

  /** The address names the previous account's task. */
  #forgetPlace(): void {
    window.history.replaceState(null, "", "/");
  }

  #hear(message: SessionMessage): void {
    const state = this.#state;
    if (message.type === "account") {
      if (state.status === "signed-in") {
        if (state.user.id === message.id) return;
        this.#forgetPlace();
        this.#leave({ status: "loading" });
      }
    } else if (state.status === "signed-in") {
      this.#forgetPlace();
      this.#leave({ status: "signed-out" });
    }
    this.#applied = ++this.#sent;
    this.#pending = null;
    void this.check();
  }

  #tell(message: SessionMessage): void {
    this.#channel?.postMessage(message);
  }

  #set(state: CloudSessionState): void {
    this.#state = state;
    for (const listener of this.#listeners) listener();
  }
}

function cloudFetch(
  origin: string,
  path: string,
  init?: RequestInit,
  signal?: AbortSignal,
): Promise<Response> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  return fetch(`${origin}${path}`, {
    ...init,
    credentials: "include",
    // The browser's cache is not keyed by account.
    cache: "no-store",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
}

function forAccount(accountId: string, init?: RequestInit): RequestInit {
  const headers = new Headers(init?.headers);
  headers.set(ACCOUNT_HEADER, accountId);
  return { ...init, headers };
}

/** The server refused, because the browser is signed in as somebody else now. */
async function isAccountChanged(response: Response): Promise<boolean> {
  if (response.status !== 409) return false;
  const body = (await response
    .clone()
    .json()
    .catch(() => null)) as { code?: unknown } | null;
  return body?.code === "account_changed";
}

async function fetchIdentity(origin: string): Promise<CloudIdentity> {
  let response: Response;
  try {
    response = await cloudFetch(origin, "/api/me");
  } catch {
    return { kind: "unavailable", reason: "network" };
  }
  if (response.status === 401) return { kind: "signed-out" };
  const body = (await response.json().catch(() => null)) as {
    code?: unknown;
    user?: Partial<Record<keyof CloudUser, unknown>>;
  } | null;
  if (response.status === 403 && body?.code === "not_open") {
    return { kind: "not-open" };
  }
  const user = body?.user;
  if (!response.ok || typeof user?.id !== "string" || !user.id) {
    return { kind: "unavailable", reason: "server" };
  }
  return {
    kind: "user",
    user: {
      id: user.id,
      name: typeof user.name === "string" ? user.name : "",
      email: typeof user.email === "string" ? user.email : "",
      usageCounted: user.usageCounted === true,
    },
  };
}

/** Remember only that somebody is signed in, never who. */
function saveSignedIn(signedIn: boolean): void {
  if (signedIn) savePreference(SIGNED_IN_KEY, "true");
  try {
    if (!signedIn) localStorage.removeItem(SIGNED_IN_KEY);
    // Earlier versions saved the last task of each account.
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("eqnx.lastTask:")) localStorage.removeItem(key);
    }
  } catch {
    // Storage is unavailable, so nothing was saved either.
  }
}

export function useCloudSessionState(session: CloudSession): CloudSessionState {
  return useSyncExternalStore(session.subscribe, session.getState);
}

export type CloudAccount = { session: CloudSession; user: CloudUser };

/** Null on the local board, which has no cloud session. */
export const CloudAccountContext = createContext<CloudAccount | null>(null);

export function useCloudAccount(): CloudAccount | null {
  return useContext(CloudAccountContext);
}
