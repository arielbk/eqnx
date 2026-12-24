import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  openTraceStore,
  readSyncStatus,
  writeSyncIdentity,
} from "@trace/core";
import { createLocalAuthService } from "./local-auth.ts";
import { createServeRequestListener } from "./serve.ts";

let home: string;
let env: Record<string, string | undefined>;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "trace-local-auth-"));
  env = { HOME: home, TRACE_SERVER_URL: "http://auth.test" };
});

afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

type HostedRequest = { url: string; body?: unknown };

/**
 * A fake hosted auth server: RFC 8628 device code, a token endpoint that stays
 * pending until {@link HostedAuth.approve} is called, and a
 * session identity.
 */
type HostedAuth = {
  fetch: typeof globalThis.fetch;
  requests: HostedRequest[];
  approve: () => void;
};

function hostedAuth(
  account: {
    /** Device-code lifetime; the default is long enough never to expire mid-test. */
    expiresIn?: number;
    /** Who the bearer token belongs to, as `/api/auth/get-session` reports it. */
    user?: { id?: string; name?: string; email?: string };
  } = {},
): HostedAuth {
  let approved = false;
  const requests: HostedRequest[] = [];
  const fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    requests.push({
      url,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    if (url.endsWith("/device/code")) {
      return Response.json({
        device_code: "device-code",
        user_code: "ABCD-EFGH",
        verification_uri: "https://auth.test/device",
        verification_uri_complete: "https://auth.test/device?user_code=ABCD-EFGH",
        interval: 0,
        expires_in: account.expiresIn ?? 3_600,
      });
    }
    if (url.endsWith("/device/token")) {
      return approved
        ? Response.json({ access_token: "bearer-token" })
        : Response.json({ error: "authorization_pending" }, { status: 400 });
    }
    if (url.endsWith("/get-session")) {
      return Response.json({
        user: account.user ?? {
          id: "octocat",
          name: "The Octocat",
          email: "octocat@github.com",
        },
      });
    }
    return Response.json({ error: "not_found" }, { status: 404 });
  }) as typeof globalThis.fetch;
  return { fetch, requests, approve: () => (approved = true) };
}

type Listener = (req: IncomingMessage, res: ServerResponse) => void;

/** The `eqnx serve` request listener over a local auth service that talks to
 * `hosted` instead of the real sync server. */
function makeListener(hosted: HostedAuth): Listener {
  return createServeRequestListener(
    join(home, ".trace", "trace.sqlite"),
    undefined,
    true,
    undefined,
    undefined,
    createLocalAuthService(env, {
      fetch: hosted.fetch,
      sleep: async () => undefined,
    }),
  );
}

type CapturedResponse = { status: number; body: string };

/** Drive one request through the listener, resolving when it responds. */
function request(
  listener: Listener,
  method: string,
  url: string,
  body?: string,
): Promise<CapturedResponse> {
  return new Promise((resolve) => {
    const captured: CapturedResponse = { status: 200, body: "" };
    const res = {
      set statusCode(value: number) {
        captured.status = value;
      },
      get statusCode() {
        return captured.status;
      },
      setHeader() {},
      end(chunk?: string) {
        captured.body = chunk ?? "";
        resolve(captured);
      },
    } as unknown as ServerResponse;

    const req = Object.assign(new EventEmitter(), {
      method,
      url,
      headers: { host: "127.0.0.1:4317" },
    }) as unknown as IncomingMessage;
    listener(req, res);
    if (method === "POST") {
      if (body !== undefined) req.emit("data", Buffer.from(body));
      req.emit("end");
    }
  });
}

type AttemptView = {
  attemptId: string;
  state: string;
  provider: string;
  verificationUrl: string;
  userCode: string;
  identity?: string;
  error?: string;
};

async function startLogin(
  listener: Listener,
  provider = "github",
): Promise<AttemptView> {
  const response = await request(
    listener,
    "POST",
    "/api/local-auth/login",
    JSON.stringify({ provider }),
  );
  expect(response.status).toBe(200);
  return JSON.parse(response.body) as AttemptView;
}

function readAttemptResponse(
  listener: Listener,
  attemptId: string,
): Promise<CapturedResponse> {
  return request(listener, "GET", `/api/local-auth/login/${attemptId}`);
}

async function readAttempt(
  listener: Listener,
  attemptId: string,
): Promise<AttemptView> {
  const response = await readAttemptResponse(listener, attemptId);
  expect(response.status).toBe(200);
  return JSON.parse(response.body) as AttemptView;
}

/** Poll the attempt until the detached device sequence reaches `state`. */
async function waitForState(
  listener: Listener,
  attemptId: string,
  state: string,
): Promise<AttemptView> {
  for (let poll = 0; poll < 500; poll += 1) {
    const attempt = await readAttempt(listener, attemptId);
    if (attempt.state === state) return attempt;
  }
  throw new Error(`login attempt never reached ${state}`);
}

test("the board starts a login and receives an attempt plus the hosted verification URL", async () => {
  const hosted = hostedAuth();

  const attempt = await startLogin(makeListener(hosted));

  expect(attempt).toMatchObject({
    state: "waiting-for-approval",
    provider: "github",
    verificationUrl: "https://auth.test/device?user_code=ABCD-EFGH",
    userCode: "ABCD-EFGH",
  });
  expect(attempt.attemptId).toEqual(expect.any(String));
  expect(hosted.requests[0]).toEqual({
    url: "http://auth.test/api/auth/device/code",
    body: { client_id: "trace-cli", provider: "github" },
  });
});

test("a Google login is the same device workflow under a forwarded provider", async () => {
  const hosted = hostedAuth();
  const listener = makeListener(hosted);

  const started = await startLogin(listener, "google");

  // The provider is a hint the hosted approval page carries through social
  // sign-in; nothing about the local sequence changes for it.
  expect(hosted.requests[0]).toEqual({
    url: "http://auth.test/api/auth/device/code",
    body: { client_id: "trace-cli", provider: "google" },
  });
  expect(started.provider).toBe("google");

  hosted.approve();
  const approved = await waitForState(
    listener,
    started.attemptId,
    "complete",
  );

  // The provider survives to the settled attempt, so the board's retry keeps it.
  expect(approved.provider).toBe("google");
});

test("an unapproved attempt keeps reporting that it waits for the browser", async () => {
  const hosted = hostedAuth();
  const listener = makeListener(hosted);

  const started = await startLogin(listener);
  const polled = await readAttempt(listener, started.attemptId);

  expect(polled.state).toBe("waiting-for-approval");
  expect(polled.attemptId).toBe(started.attemptId);
  // The device code is being polled while the user is away in the browser.
  expect(
    hosted.requests.filter((entry) => entry.url.endsWith("/device/token")).length,
  ).toBeGreaterThan(0);
});

test("signing out from the board clears the bearer token and the board's status", async () => {
  const hosted = hostedAuth();
  const listener = makeListener(hosted);
  const started = await startLogin(listener);
  hosted.approve();
  await waitForState(listener, started.attemptId, "complete");

  const response = await request(listener, "POST", "/api/local-auth/logout");

  expect(response.status).toBe(200);
  expect(existsSync(join(home, ".trace", "auth.json"))).toBe(false);
  expect(readSyncStatus(join(home, ".trace", "trace.sqlite"))).toEqual({
    state: "logged-out",
  });
});

test("cancelling an attempt stops the device polling and stores nothing", async () => {
  const hosted = hostedAuth();
  const listener = makeListener(hosted);
  const started = await startLogin(listener);

  const cancelled = await request(
    listener,
    "POST",
    `/api/local-auth/login/${started.attemptId}/cancel`,
  );

  expect(cancelled.status).toBe(200);
  expect((JSON.parse(cancelled.body) as AttemptView).state).toBe("cancelled");

  // Approval after the fact must not revive a cancelled attempt.
  hosted.approve();
  const polls = hosted.requests.length;
  for (let i = 0; i < 5; i += 1) {
    expect((await readAttempt(listener, started.attemptId)).state).toBe(
      "cancelled",
    );
  }
  expect(hosted.requests.length).toBe(polls);
  expect(existsSync(join(home, ".trace", "auth.json"))).toBe(false);
});

test("an unapproved device code expires instead of polling forever", async () => {
  // interval 0 is floored to the RFC 8628 minimum of 5s, so a 10s lifetime
  // allows exactly two polls before the attempt gives up.
  const hosted = hostedAuth({ expiresIn: 10 });
  const listener = makeListener(hosted);
  const started = await startLogin(listener);

  const attempt = await waitForState(listener, started.attemptId, "expired");

  expect(attempt.error).toMatch(/expired/i);
  expect(existsSync(join(home, ".trace", "auth.json"))).toBe(false);
});

test("no local-auth response ever carries the bearer token to the browser", async () => {
  const hosted = hostedAuth();
  const listener = makeListener(hosted);
  const bodies: string[] = [];

  const started = await startLogin(listener);
  bodies.push(JSON.stringify(started));
  hosted.approve();
  bodies.push(
    JSON.stringify(
      await waitForState(listener, started.attemptId, "complete"),
    ),
  );
  bodies.push((await request(listener, "POST", "/api/local-auth/logout")).body);

  // The token was really issued — this is not a vacuous assertion.
  expect(
    hosted.requests.some((entry) => entry.url.endsWith("/device/token")),
  ).toBe(true);
  for (const body of bodies) {
    expect(body).not.toContain("bearer-token");
    expect(body).not.toContain("accessToken");
  }
});

test("a machine with nothing in flight has no outstanding login", async () => {
  const hosted = hostedAuth();
  const service = createLocalAuthService(env, {
    fetch: hosted.fetch,
    sleep: async () => undefined,
  });

  expect(service.readCurrentLogin()).toBeNull();

  // A settled attempt is over, not outstanding: cancelling must not leave
  // something for the next opened popover to walk back into.
  const started = await service.startLogin("github");
  service.cancelLogin(started.attemptId);
  expect(service.readCurrentLogin()).toBeNull();
});

type Service = ReturnType<typeof createLocalAuthService>;

/**
 * A local auth service holding the serving process's background-sync trigger,
 * as a spy. Everything below asserts at that seam: whether a completed login
 * asks for a sync, never whether a sync happened.
 */
function serviceWithSyncTrigger(hosted: HostedAuth): {
  service: Service;
  requestSync: ReturnType<typeof vi.fn>;
} {
  const requestSync = vi.fn();
  return {
    service: createLocalAuthService(env, {
      fetch: hosted.fetch,
      sleep: async () => undefined,
      onLoginComplete: requestSync,
    }),
    requestSync,
  };
}

/** Poll the in-memory service until its detached device sequence settles. */
async function waitForServiceState(
  service: Service,
  attemptId: string,
  state: string,
): Promise<void> {
  for (let poll = 0; poll < 500; poll += 1) {
    // The sequence runs detached from `startLogin`, so a synchronous loop would
    // never let it progress — yielding is what advances it.
    await Promise.resolve();
    if (service.readLogin(attemptId)?.state === state) return;
  }
  throw new Error(`login attempt never reached ${state}`);
}

test("an expired attempt never syncs", async () => {
  // interval 0 is floored to the RFC 8628 minimum of 5s, so a 10s lifetime
  // allows exactly two polls before the attempt gives up.
  const hosted = hostedAuth({ expiresIn: 10 });
  const { service, requestSync } = serviceWithSyncTrigger(hosted);

  const started = await service.startLogin("github");
  await waitForServiceState(service, started.attemptId, "expired");

  expect(requestSync).not.toHaveBeenCalled();
});

test("a failed attempt never syncs", async () => {
  const hosted = hostedAuth();
  // The hosted server refuses the approval outright: a settled failure, not a
  // pending one.
  const rejecting: HostedAuth = {
    ...hosted,
    fetch: (async (input: unknown, init?: RequestInit) =>
      String(input).endsWith("/device/token")
        ? Response.json({ error: "access_denied" }, { status: 400 })
        : hosted.fetch(input as string, init)) as typeof globalThis.fetch,
  };
  const { service, requestSync } = serviceWithSyncTrigger(rejecting);

  const started = await service.startLogin("github");
  await waitForServiceState(service, started.attemptId, "failed");

  expect(requestSync).not.toHaveBeenCalled();
});

test("the endpoints refuse what they cannot serve", async () => {
  const hosted = hostedAuth();
  const listener = makeListener(hosted);

  // A board tab left open across a `eqnx serve` restart holds a dead attempt.
  expect((await readAttemptResponse(listener, "no-such-attempt")).status).toBe(404);
  expect(
    (
      await request(
        listener,
        "POST",
        "/api/local-auth/login",
        JSON.stringify({ provider: "myspace" }),
      )
    ).status,
  ).toBe(400);
});

test("a machine with no sync server cannot start a login", async () => {
  env = { HOME: home };
  const response = await request(
    makeListener(hostedAuth()),
    "POST",
    "/api/local-auth/login",
    JSON.stringify({ provider: "github" }),
  );

  expect(response.status).toBe(400);
  expect(response.body).toContain("No sync server configured");
});

/** Sign this machine fully into an account, leaving it bound to it. */
async function signInTo(user: { id: string; email: string }): Promise<void> {
  const hosted = hostedAuth({ user });
  const listener = makeListener(hosted);
  const started = await startLogin(listener);
  hosted.approve();
  await waitForState(listener, started.attemptId, "complete");
}

test("a machine bound to one account refuses to sign into another", async () => {
  await signInTo({ id: "octocat", email: "octocat@github.com" });
  const before = readFileSync(join(home, ".trace", "auth.json"), "utf8");

  const hosted = hostedAuth({ user: { id: "hubot", email: "hubot@github.com" } });
  const listener = makeListener(hosted);
  const started = await startLogin(listener);
  hosted.approve();
  const attempt = await waitForState(listener, started.attemptId, "failed");

  expect(attempt.error).toMatch(/already holds work/i);
  expect(attempt.error).toContain("octocat@github.com");
  expect(readFileSync(join(home, ".trace", "auth.json"), "utf8")).toBe(before);
});

test("signing back into the account this machine already belongs to still works", async () => {
  const user = { id: "octocat", email: "octocat@github.com" };
  await signInTo(user);
  await signInTo(user);
});

/** A store that has synced with some account before this machine recorded which. */
function storeWithSyncHistory(): void {
  const store = openTraceStore(join(home, ".trace", "trace.sqlite"));
  try {
    store.setSyncCursor("rows", "42");
  } finally {
    store.close();
  }
}

test("a store that synced with an unknown account is left for the terminal to confirm", async () => {
  storeWithSyncHistory();
  const hosted = hostedAuth();
  const listener = makeListener(hosted);
  const started = await startLogin(listener);

  hosted.approve();
  const attempt = await waitForState(listener, started.attemptId, "failed");

  expect(attempt.error).toContain("eqnx login");
  expect(existsSync(join(home, ".trace", "auth.json"))).toBe(false);
});

test("a moved server that knows another id is left for the terminal to confirm", async () => {
  const databasePath = join(home, ".trace", "trace.sqlite");
  openTraceStore(databasePath).close();
  writeSyncIdentity(databasePath, {
    serverUrl: "https://old.test",
    accountId: "old-id",
    identity: "The Octocat <octocat@github.com>",
  });
  const hosted = hostedAuth();
  const listener = makeListener(hosted);
  const started = await startLogin(listener);

  hosted.approve();
  const attempt = await waitForState(listener, started.attemptId, "failed");

  expect(attempt.error).toContain("eqnx login");
  expect(existsSync(join(home, ".trace", "auth.json"))).toBe(false);
});

test("approving stores the credentials, says who signed in and syncs once", async () => {
  const hosted = hostedAuth();
  const { service, requestSync } = serviceWithSyncTrigger(hosted);
  const started = await service.startLogin("github");
  expect(service.readCurrentLogin()?.attemptId).toBe(started.attemptId);
  expect(requestSync).not.toHaveBeenCalled();

  hosted.approve();
  await waitForServiceState(service, started.attemptId, "complete");

  expect(service.readCurrentLogin()).toBeNull();
  expect(requestSync).toHaveBeenCalledOnce();
  expect(
    JSON.parse(readFileSync(join(home, ".trace", "auth.json"), "utf8")),
  ).toEqual({ accessToken: "bearer-token" });
  expect(readSyncStatus(join(home, ".trace", "trace.sqlite"))).toEqual({
    state: "never-synced",
    restore: { phase: "metadata" },
    identity: "The Octocat <octocat@github.com>",
  });
});

test("starting a second login gives up on the one it supersedes", async () => {
  const hosted = hostedAuth();
  const { service, requestSync } = serviceWithSyncTrigger(hosted);
  const abandoned = await service.startLogin("github");
  const current = await service.startLogin("github");
  hosted.approve();
  await waitForServiceState(service, current.attemptId, "complete");
  expect(service.readLogin(abandoned.attemptId)?.state).toBe("cancelled");
  expect(requestSync).toHaveBeenCalledOnce();
});

test("cancelling while the account is being read cannot persist credentials late", async () => {
  const hosted = hostedAuth();
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => { release = resolve; });
  let reading = false;
  const service = createLocalAuthService(env, {
    fetch: (async (input, init) => {
      if (String(input).endsWith("/get-session")) { reading = true; await delayed; }
      return hosted.fetch(input, init);
    }) as typeof fetch,
    sleep: async () => {},
  });
  const attempt = await service.startLogin("github");
  hosted.approve();
  for (let i = 0; i < 100 && !reading; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  expect(reading).toBe(true);
  service.cancelLogin(attempt.attemptId);
  release();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(service.readLogin(attempt.attemptId)?.state).toBe("cancelled");
  expect(existsSync(join(home, ".trace", "auth.json"))).toBe(false);
});

