import {
  assertStoreAccount,
  commitAccountCredentials,
  hasUnknownSyncHistory,
  resolveSyncAccount,
  UNKNOWN_ACCOUNT_MESSAGE,
} from "./account-binding.ts";
import { randomUUID } from "node:crypto";
import {
  type LocalAuthService,
  type LoginAttemptView,
  resolveDatabasePath,
  type LoginProvider,
  updateSyncStatusFile,
} from "@trace/core";
import {
  clearStoredCredentials,
  DeviceCodeExpiredError,
  pollForAccessToken,
  requestDeviceAuthorization,
  requireServerUrl,
  type AuthFetch,
  type DeviceAuthorization,
} from "./auth-service.ts";
import type { Env } from "./commands/seam.ts";

/**
 * The board adapter over the machine-local auth service: it runs the same
 * device authorization sequence as `eqnx login`, but instead of prompting a
 * terminal it parks the attempt in memory as a {@link LoginAttemptView} the
 * board can poll through `eqnx serve`.
 *
 * Attempts live only in the serving process's memory. Restarting `eqnx serve`
 * abandons any in-flight login, which is the right trade: an attempt is a
 * short-lived foreground interaction, and nothing about it is worth persisting
 * beside the credentials it may produce.
 */

export interface LocalAuthDependencies {
  fetch: AuthFetch;
  sleep: (milliseconds: number) => Promise<void>;
  /**
   * Called once per login that reaches `complete`. The serving process passes
   * its background-sync trigger here: a machine that just signed in has
   * documents waiting for it, and should not have to wait out the periodic
   * interval to see them.
   */
  onLoginComplete: () => void;
}

/** An attempt in flight, plus the parts of it the board must never see. */
interface LoginAttempt {
  view: LoginAttemptView;
  cancelled: boolean;
  /** Fired by {@link setView}, once, when this attempt reaches `complete`. */
  onComplete: () => void;
}

export function createLocalAuthService(
  env: Env,
  dependencies: Partial<LocalAuthDependencies> = {},
): LocalAuthService {
  const fetch = dependencies.fetch ?? globalThis.fetch;
  const sleep =
    dependencies.sleep ??
    ((milliseconds: number) =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, milliseconds);
      }));
  const onLoginComplete = dependencies.onLoginComplete ?? (() => {});

  const attempts = new Map<string, LoginAttempt>();

  /** Stop waiting on an attempt, for good. Cancelled is what every path checks
   * before it stores anything. */
  function giveUp(attempt: LoginAttempt): void {
    attempt.cancelled = true;
    if (!SETTLED_STATES.includes(attempt.view.state)) {
      setView(attempt, { ...attempt.view, state: "cancelled" });
    }
  }

  return {
    async startLogin(provider: LoginProvider): Promise<LoginAttemptView> {
      const serverUrl = requireServerUrl(env);
      const device = await requestDeviceAuthorization(
        serverUrl,
        fetch,
        provider,
      );
      // Only once there is a new attempt to stand in its place: a device
      // authorization that fails leaves the user with the login they had.
      // Two approved attempts would hold two bearer tokens for one store, and
      // the abandoned one would still be able to finish and sync behind the
      // user's back.
      for (const live of attempts.values()) giveUp(live);
      const attempt: LoginAttempt = {
        view: {
          attemptId: randomUUID(),
          state: "waiting-for-approval",
          provider,
          verificationUrl: device.verificationUrl,
          userCode: device.userCode,
        },
        cancelled: false,
        onComplete: onLoginComplete,
      };
      attempts.set(attempt.view.attemptId, attempt);

      // The board polls `GET /api/local-auth/login/:attemptId` for progress, so
      // the sequence runs detached from the request that started it. Every
      // outcome is recorded on the attempt; nothing is thrown into the void.
      void completeLogin(env, serverUrl, fetch, sleep, device, attempt);

      return attempt.view;
    },

    readLogin(attemptId: string): LoginAttemptView | null {
      const attempt = attempts.get(attemptId);
      return attempt ? attempt.view : null;
    },

    readCurrentLogin(): LoginAttemptView | null {
      // Newest first: starting a second login supersedes whatever the user
      // walked away from, so the one they are standing in front of wins.
      for (const attempt of [...attempts.values()].reverse()) {
        if (!SETTLED_STATES.includes(attempt.view.state)) return attempt.view;
      }
      return null;
    },

    cancelLogin(attemptId: string): LoginAttemptView | null {
      const attempt = attempts.get(attemptId);
      if (!attempt) return null;
      giveUp(attempt);
      return attempt.view;
    },

    logout(): void {
      clearStoredCredentials(env);
    },
  };
}

/** Drive an approved device code through to stored credentials. */
async function completeLogin(
  env: Env,
  serverUrl: string,
  fetch: AuthFetch,
  sleep: LocalAuthDependencies["sleep"],
  device: DeviceAuthorization,
  attempt: LoginAttempt,
): Promise<void> {
  try {
    const accessToken = await pollForAccessToken(
      serverUrl,
      fetch,
      sleep,
      device,
      () => attempt.cancelled,
    );
    const account = await resolveSyncAccount(serverUrl, fetch, accessToken);
    assertStoreAccount(env, serverUrl, account);
    if (hasUnknownSyncHistory(env)) throw new Error(UNKNOWN_ACCOUNT_MESSAGE);
    // Nothing asynchronous from here on, so a cancellation cannot land between
    // the check and the credentials it is meant to stop.
    if (attempt.cancelled) return;
    commitAccountCredentials(env, serverUrl, account, accessToken);
    const identity = account.identity ? { identity: account.identity } : {};
    try {
      updateSyncStatusFile(resolveDatabasePath(env), {
        loggedIn: true,
        ...identity,
        lastError: undefined,
        activeRun: undefined,
        restore: { phase: "metadata" },
      });
    } catch {
      /* Status is presentational; the credential commit already succeeded. */
    }
    setView(attempt, { ...attempt.view, state: "complete", ...identity });
  } catch (error) {
    settleFailure(attempt, error);
  }
}

/**
 * The one writer of an attempt's view, and the one place a login is observed to
 * complete. Hanging the completion hook off the *transition* into `complete` —
 * rather than off each of the paths that reaches it — is what makes "one sync
 * per login" true of all of them, and true only once: a later write that leaves
 * the attempt complete does not fire it again.
 */
function setView(attempt: LoginAttempt, view: LoginAttemptView): void {
  const completed =
    view.state === "complete" && attempt.view.state !== "complete";
  attempt.view = view;
  if (completed) attempt.onComplete();
}

/** States an attempt never leaves once it reaches them. */
const SETTLED_STATES: readonly LoginAttemptView["state"][] = [
  "complete",
  "failed",
  "expired",
  "cancelled",
];

export const LOGIN_EXPIRED_MESSAGE =
  "The sign-in request expired before it was approved. Start again to sign in.";

function settleFailure(attempt: LoginAttempt, error: unknown): void {
  // A cancelled attempt tears the polling loop down by throwing; the user's
  // explicit cancellation is the outcome that matters, not the interruption.
  if (attempt.cancelled) return;
  if (error instanceof DeviceCodeExpiredError) {
    setView(attempt, {
      ...attempt.view,
      state: "expired",
      error: LOGIN_EXPIRED_MESSAGE,
    });
    return;
  }
  const message = error instanceof Error ? error.message : String(error);
  setView(attempt, { ...attempt.view, state: "failed", error: message });
}
