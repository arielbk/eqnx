import {
  chmodSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  resolveDatabasePath,
  writeSyncStatusFile,
} from "@trace/core";
import type { Env } from "./commands/seam.ts";

/**
 * The machine-local auth service: the device authorization sequence and
 * credential persistence, with no presentation attached.
 *
 * Two adapters drive it — the terminal (`eqnx login`, in `commands/auth.ts`)
 * and the board (`local-auth.ts`, behind `eqnx serve`'s `/api/local-auth`
 * endpoints). Both must reach the same hosted endpoints and write the same
 * files, so the sequence lives here once rather than being reimplemented per
 * surface.
 */

export const CLIENT_ID = "trace-cli";
export const DEVICE_GRANT_TYPE = "urn:ietf:params:oauth:grant-type:device_code";
// RFC 8628 makes expires_in required, but a server that omits it must not
// grant us an immortal polling loop; Better Auth's default lifetime is 30min.
export const DEVICE_CODE_LIFETIME_FALLBACK_SECONDS = 30 * 60;

export type AuthFetch = typeof globalThis.fetch;

export interface DeviceAuthorization {
  deviceCode: string;
  userCode: string;
  /** The page where the user types the code. */
  verificationPage: string;
  /** The same page with whatever else the server put in the link, such as the
   * sign-in provider the board asked for. */
  verificationUrl: string;
  intervalSeconds: number;
  expiresInSeconds: number;
}

/** Ask the hosted server for a device code to approve. */
export async function requestDeviceAuthorization(
  serverUrl: string,
  fetch: AuthFetch,
  provider?: string,
): Promise<DeviceAuthorization> {
  const response = await fetch(`${serverUrl}/api/auth/device/code`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_id: CLIENT_ID,
      ...(provider ? { provider } : {}),
    }),
  });
  const code = await readJson<DeviceCodeResponse>(response);

  if (!response.ok) throw new Error(errorMessage(code));
  if (!code.device_code || !code.user_code || !code.verification_uri) {
    throw new Error("Auth server returned an invalid device code response");
  }

  return {
    deviceCode: code.device_code,
    userCode: code.user_code,
    verificationPage: code.verification_uri,
    verificationUrl: code.verification_uri_complete ?? code.verification_uri,
    // RFC 8628: poll no faster than every 5 seconds.
    intervalSeconds: Math.max(code.interval ?? 5, 5),
    expiresInSeconds: code.expires_in ?? DEVICE_CODE_LIFETIME_FALLBACK_SECONDS,
  };
}

export const DEVICE_CODE_EXPIRED_MESSAGE =
  "Device code expired before the login was approved. Run eqnx login to try again.";

/** Thrown when the device code's lifetime runs out unapproved. Distinguished
 * from any other failure so an adapter can word the outcome for its own surface
 * (the board has no terminal to run `eqnx login` in). */
export class DeviceCodeExpiredError extends Error {
  constructor() {
    super(DEVICE_CODE_EXPIRED_MESSAGE);
    this.name = "DeviceCodeExpiredError";
  }
}

/**
 * Poll the token endpoint until the user approves, the attempt is refused, the
 * device code expires, or `shouldStop` asks us to give up (the board's cancel
 * action). Returns the bearer token; every other outcome throws.
 */
export async function pollForAccessToken(
  serverUrl: string,
  fetch: AuthFetch,
  sleep: (milliseconds: number) => Promise<void>,
  device: DeviceAuthorization,
  shouldStop?: () => boolean,
): Promise<string> {
  let interval = device.intervalSeconds;
  // Stop once the device code expires instead of polling forever on an
  // abandoned browser flow.
  for (let waited = 0; waited < device.expiresInSeconds; waited += interval) {
    await sleep(interval * 1_000);
    if (shouldStop?.()) throw new Error("Login cancelled");
    const response = await fetch(`${serverUrl}/api/auth/device/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_id: CLIENT_ID,
        device_code: device.deviceCode,
        grant_type: DEVICE_GRANT_TYPE,
      }),
    });
    const token = await readJson<TokenResponse>(response);

    if (response.ok && token.access_token) return token.access_token;
    if (token.error === "authorization_pending") continue;
    if (token.error === "slow_down") {
      interval += 5;
      continue;
    }
    throw new Error(errorMessage(token));
  }
  throw new DeviceCodeExpiredError();
}

export interface AuthToken {
  accessToken: string;
}

export function resolveAuthTokenPath(env: Env): string {
  return join(env.HOME ?? homedir(), ".trace", "auth.json");
}

export function readAuthToken(env: Env): AuthToken | null {
  try {
    const token = JSON.parse(
      readFileSync(resolveAuthTokenPath(env), "utf8"),
    ) as AuthToken;
    return typeof token.accessToken === "string" && token.accessToken.trim() ? token : null;
  } catch {
    return null;
  }
}

export function writeAuthToken(env: Env, token: AuthToken): void {
  const path = resolveAuthTokenPath(env);
  const dir = join(path, "..");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const temporaryPath = `${path}.${process.pid}.tmp`;
  writeFileSync(temporaryPath, JSON.stringify(token), { mode: 0o600 });
  renameSync(temporaryPath, path);
  chmodSync(path, 0o600);
}

/** Remove the machine's bearer token and reset the board's sync header. */
export function clearStoredCredentials(env: Env): void {
  rmSync(resolveAuthTokenPath(env), { force: true });
  // Clear the board's sync header so it falls back to "not logged in".
  try {
    writeSyncStatusFile(resolveDatabasePath(env), { loggedIn: false });
  } catch {
    // Best-effort: a missing database path must not fail logout.
  }
}

/** Resolve a display identity (`name <email>` / name / email / id) from a session. */
export function identityFromSession(session: SessionResponse): string | null {
  const user = session.user;
  if (!user) return null;
  const label = user.name ?? user.email ?? user.id;
  if (!label) return null;
  const email = user.email ? ` <${user.email}>` : "";
  return `${label}${email}`;
}

export class AuthenticationRequiredError extends Error {
  constructor() {
    super("Your sign-in has expired. Sign in again to sync this device.");
    this.name = "AuthenticationRequiredError";
  }
}

/** Signed in, but the account has not been let in yet. Signing in again would
 * not help, so the sign-in is kept. */
export class AccountNotOpenError extends Error {
  constructor() {
    super(
      "You are signed in, but EQNX Cloud is not open to this account yet. Your work stays on this machine.",
    );
    this.name = "AccountNotOpenError";
  }
}

export class ServerUnreachableError extends Error {
  constructor(serverUrl: string) {
    super(
      `Could not reach the sync server at ${serverUrl}. Check your connection and try again.`,
    );
    this.name = "ServerUnreachableError";
  }
}

export async function fetchSession(
  serverUrl: string,
  fetch: AuthFetch,
  accessToken: string,
): Promise<SessionResponse | null> {
  let response;
  try {
    response = await fetch(`${serverUrl}/api/auth/get-session`, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
  } catch {
    throw new ServerUnreachableError(serverUrl);
  }
  const session = await readJson<SessionResponse>(response);
  if (response.status === 403 && session?.code === "not_open") {
    throw new AccountNotOpenError();
  }
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error("Could not check sign-in status. Try again when the sync service is available.");
  return session;
}

export async function readJson<T>(response: Response): Promise<T & ErrorResponse> {
  try {
    return (await response.json()) as T & ErrorResponse;
  } catch {
    return {} as T & ErrorResponse;
  }
}

export function errorMessage(response: ErrorResponse): string {
  return (
    response.error_description ?? response.error ?? "Authentication request failed"
  );
}

interface DeviceCodeResponse {
  device_code?: string;
  user_code?: string;
  verification_uri?: string;
  verification_uri_complete?: string;
  interval?: number;
  expires_in?: number;
}

interface TokenResponse extends ErrorResponse {
  access_token?: string;
}

export interface ErrorResponse {
  error?: string;
  code?: string;
  error_description?: string;
}

export interface SessionResponse {
  user?: { id?: string; name?: string; email?: string };
}
