import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  type LoginAttemptView,
  type LoginProvider,
  type SyncStatusResponse,
} from "@trace/core/browser";
import { CircleUser, Loader2, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { formatRelativeTime } from "../format.ts";
import {
  cancelLogin,
  postLogout,
  startLogin,
  traceQueryKey,
  useCurrentLogin,
  isForgottenLogin,
  useLoginAttempt,
  useSyncStatus,
} from "../lib/api.ts";
import { useTraceDataSource } from "../lib/trace-data-source.ts";
import { cn } from "../lib/utils.ts";
import { ThemeSwitch } from "./ThemeSwitch.tsx";
import { Dropdown, DropdownContent, DropdownTrigger } from "./ui/Dropdown.tsx";
import { StepFade, StepFadeGroup } from "./ui/StepFade.tsx";

/**
 * The board's global account control: a user-circle button in the shared header
 * with a sync-state indicator, opening a popover that reports the machine's
 * Cloud Sync state and signs it in or out. It replaces the long status sentence
 * the task list used to carry, so the same information is one click away from
 * every board page.
 *
 * The state it reports comes from the local `GET /api/sync/status` endpoint —
 * the board never contacts the hosted sync service to render account state, and
 * a login is performed by the serving process rather than here.
 *
 * The menu stays read-only about synchronization: there is no AutoSync toggle
 * and no "Sync now", because AutoSync is a machine-local CLI setting and an
 * on-demand sync belongs to `eqnx sync`. Signing in and out are the
 * exceptions, because a terminal was previously the only way to do either.
 */
export function AccountMenu({
  now,
  variant = "default",
}: {
  now?: Date;
  /**
   * `"bare"` renders the trigger as the sidebar footer's borderless 28x28 icon
   * button; the default is the bordered round header button.
   */
  variant?: "default" | "bare";
}) {
  const { data, isError } = useSyncStatus();
  const account = isError ? unreachable() : describeAccount(data, now);

  return (
    <Dropdown>
      <DropdownTrigger
        className={cn(
          "t-control relative inline-flex items-center justify-center cursor-pointer",
          variant === "bare"
            ? "size-7 rounded-md border-0 bg-transparent text-subtle hover:text-heading"
            : "size-8 rounded-full border border-border bg-surface text-text hover:text-accent hover:border-border-strong",
        )}
        aria-label={account.triggerLabel}
        data-sync-state={account.state}
      >
        <CircleUser size={variant === "bare" ? 15 : 16} aria-hidden="true" />
        <SyncIndicator state={account.state} />
      </DropdownTrigger>
      <DropdownContent
        aria-label="Account"
        align="end"
        sideOffset={8}
        className="w-64 text-caption text-text"
      >
        {/* Identity block: the name leads, the address is supporting
            detail, and each gets its own line so neither wraps. */}
        <div className="flex items-center gap-2.5 px-3 py-2.5">
          <span className="inline-flex items-center justify-center size-7 shrink-0 rounded-full bg-chip-bg text-text-muted">
            <CircleUser size={15} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex flex-col">
            <span className="truncate font-semibold text-text">
              {account.name ?? "Not signed in"}
            </span>
            {account.email ? (
              <span className="truncate font-mono text-meta text-text-muted">
                {account.email}
              </span>
            ) : null}
          </span>
        </div>

        <div className={SECTION}>
          <p className="m-0 font-semibold">Local connection</p>
          <p className="mt-1 mb-0 text-meta text-text-muted">
            This board shows work stored on this Mac. Your account syncs it with
            your other machines.
          </p>
        </div>
        <StepFadeGroup>
          <AccountBody account={account} />
        </StepFadeGroup>
        <div className={cn(SECTION, "flex flex-col gap-1.5")}>
          <p className="m-0 text-meta text-text-muted">Theme</p>
          <ThemeSwitch />
        </div>
      </DropdownContent>
    </Dropdown>
  );
}

/** Every block under the identity: the section rule plus its own padding. */
const SECTION = "border-t border-border-subtle px-3 py-2.5";

/**
 * The popover's controls, in the weights the rest of the board already uses: an
 * accent-soft primary for the step that carries a flow forward, the neutral
 * bordered control beside it, and plain text for quiet actions — cancelling,
 * dismissing, taking the destructive path. A block never offers three equally
 * loud buttons.
 */
const PRIMARY_ACTION =
  "t-control w-full rounded-control border border-transparent bg-accent-soft px-2 py-1.5 text-caption font-semibold text-accent cursor-pointer hover:border-accent disabled:cursor-default disabled:opacity-60";

const SECONDARY_ACTION =
  "t-control w-full inline-flex items-center justify-center rounded-control border border-border bg-surface px-2 py-1.5 text-caption font-semibold text-text no-underline cursor-pointer hover:text-accent hover:border-border-strong disabled:cursor-default disabled:opacity-60";

const QUIET_ACTION =
  "border-0 bg-transparent p-0 text-meta text-text-muted underline transition-colors cursor-pointer hover:text-accent disabled:cursor-default disabled:opacity-60";

/**
 * Everything below the identity, which is either a login in flight or the
 * machine's ordinary sync state and the one action available on it.
 *
 * A login is a machine-local device authorization the serving process performs
 * — the board only starts it, sends the user to the hosted approval page in a
 * new tab, and watches it.
 *
 * While an attempt is in flight the sync blocks step aside: "Sign in to sync
 * this machine's tasks" is not worth saying to someone already halfway through
 * signing in, and the popover stays short enough to take in at a glance.
 */
function AccountBody({ account }: { account: AccountDescription }) {
  const queryClient = useQueryClient();
  const source = useTraceDataSource();
  const [attemptId, setAttemptId] = useState<string | null>(null);
  // Whether this popover has settled on which attempt it watches. It is a
  // one-way latch: once the popover has adopted an attempt, or deliberately let
  // one go, the outstanding-login answer must not pull it back.
  const [claimed, setClaimed] = useState(false);
  const { data: outstanding, isPending: findingOutstanding } =
    useCurrentLogin();
  const { data: watched, error: watchError } = useLoginAttempt(attemptId);
  // A machine that no longer knows this attempt has forgotten it — `eqnx
  // serve` restarted, and attempts live in that process's memory. The login is
  // over whatever the last poll said.
  const attempt = interrupted(watched, watchError) ?? watched;

  /** Take up an attempt, wherever it came from, and watch it from here. */
  const watchAttempt = useCallback(
    (view: LoginAttemptView) => {
      queryClient.setQueryData(
        traceQueryKey(source, "login-attempt", view.attemptId),
        view,
      );
      queryClient.setQueryData(traceQueryKey(source, "current-login"), view);
      setAttemptId(view.attemptId);
      setClaimed(true);
    },
    [queryClient, source],
  );

  /** Let go of an attempt that is over — nothing is outstanding after this. */
  const forgetAttempt = useCallback(() => {
    queryClient.setQueryData(traceQueryKey(source, "current-login"), null);
    setAttemptId(null);
    setClaimed(true);
  }, [queryClient, source]);

  // A popover opens knowing nothing, so it asks. Adopting the attempt at
  // whatever state it has reached is what makes closing the popover mid-login
  // survivable: the serving process, not this component, is where an attempt
  // lives.
  useEffect(() => {
    if (claimed || !outstanding) return;
    watchAttempt(outstanding);
  }, [claimed, outstanding, watchAttempt]);

  const beginLogin = useMutation({
    mutationFn: (provider: LoginProvider) => startLogin(provider, source),
    onSuccess: (started) => {
      // Opened from the user's click so the popup is not blocked, and with
      // `noopener` so the hosted page gets no handle on the board.
      window.open(started.verificationUrl, "_blank", "noopener,noreferrer");
      watchAttempt(started);
    },
  });
  const recordAttempt = (settled: LoginAttemptView) => {
    queryClient.setQueryData(
      traceQueryKey(source, "login-attempt", settled.attemptId),
      settled,
    );
  };
  const cancel = useMutation({
    mutationFn: (attemptId: string) => cancelLogin(attemptId, source),
    onSuccess: recordAttempt,
  });
  const signOut = useMutation({
    mutationFn: () => postLogout(source),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: traceQueryKey(source, "sync-status"),
      });
    },
  });

  // A completed login is no longer an attempt worth showing: drop it and let
  // the ordinary sync status describe the now signed-in machine.
  useEffect(() => {
    if (attempt?.state !== "complete") return;
    forgetAttempt();
    void queryClient.invalidateQueries({
      queryKey: traceQueryKey(source, "sync-status"),
    });
  }, [attempt?.state, forgetAttempt, queryClient, source]);

  if (attempt && attempt.state !== "complete") {
    return (
      <LoginProgress
        attempt={attempt}
        onCancel={() => cancel.mutate(attempt.attemptId)}
        onDismiss={forgetAttempt}
        onRetry={() => {
          forgetAttempt();
          beginLogin.mutate(attempt.provider);
        }}
      />
    );
  }

  return (
    <StepFade name="account">
      {/* Sync block: the state's own dot leads the line, so the popover
          reads the same way the trigger badge does. */}
      <div
        role="status"
        aria-live="polite"
        className={cn(SECTION, "flex flex-col gap-1")}
      >
        <span className="flex items-start gap-2">
          <StateDot state={account.state} />
          <span className="min-w-0 text-text-muted">{account.headline}</span>
        </span>
        {account.detail ? (
          <span
            className="pl-4 text-meta text-text-muted wrap-anywhere"
            data-testid="account-sync-detail"
          >
            {account.detail}
          </span>
        ) : null}
      </div>

      {account.autoSyncLabel ? (
        <dl className="m-0 border-t border-border-subtle px-3 py-2 flex items-baseline justify-between gap-3">
          <dt className="m-0 text-meta text-text-muted">AutoSync</dt>
          <dd
            className="m-0 font-mono text-meta text-text"
            data-testid="account-auto-sync"
          >
            {account.autoSyncLabel}
          </dd>
        </dl>
      ) : null}

      {/* Never offered before the outstanding-login answer is in: inviting a
          second approval in that half-second is how the user ends up with two
          attempts. */}
      {account.canSignIn && !findingOutstanding ? (
        <div className={cn(SECTION, "flex flex-col gap-1.5")}>
          {/* GitHub leads on the accent control and the rest follow on the
              neutral one — not because a provider is better, but because the
              block needs one obvious way in. It is also the provider the
              serving process falls back to when none is named. */}
          {SIGN_IN_PROVIDERS.map(({ provider, label }, index) => (
            <button
              key={provider}
              type="button"
              className={index === 0 ? PRIMARY_ACTION : SECONDARY_ACTION}
              onClick={() => beginLogin.mutate(provider)}
              disabled={beginLogin.isPending}
            >
              {label}
            </button>
          ))}
          {beginLogin.isError ? (
            <p
              className="m-0 text-meta text-warning wrap-anywhere"
              data-testid="login-error"
            >
              {beginLogin.error.message}
            </p>
          ) : null}
        </div>
      ) : null}

      {account.canSignOut ? (
        <div className={SECTION}>
          <button
            type="button"
            className={SECONDARY_ACTION}
            onClick={() => signOut.mutate()}
            disabled={signOut.isPending}
          >
            Sign out
          </button>
          <p className="mt-1.5 mb-0 text-meta text-text-muted">
            Stops sync on this Mac. Your local work stays available.
          </p>
          {/* A refused sign-out has to say so. Nothing else on the popover
              changes when it fails — the machine stays signed in and the button
              stays where it was — so without this line the click reads as a
              dead control. */}
          {signOut.isError ? (
            <p
              className="mt-1.5 mb-0 text-meta text-warning wrap-anywhere"
              role="alert"
              data-testid="logout-error"
            >
              {signOut.error.message}
            </p>
          ) : null}
        </div>
      ) : null}
    </StepFade>
  );
}

/**
 * The providers a board sign-in may go through. Both take the identical
 * machine-local device workflow — the provider is only a hint the serving
 * process forwards to the hosted approval page, which carries it through social
 * sign-in. Nothing about a provider changes what the board does with the
 * result, which is why this is a list and not two code paths.
 */
const SIGN_IN_PROVIDERS: { provider: LoginProvider; label: string }[] = [
  { provider: "github", label: "Sign in with GitHub" },
  { provider: "google", label: "Sign in with Google" },
];

/** The stages of a login in flight, rendered inside the account popover. */
function LoginProgress({
  attempt,
  onCancel,
  onDismiss,
  onRetry,
}: {
  attempt: LoginAttemptView;
  onCancel: () => void;
  onDismiss: () => void;
  onRetry: () => void;
}) {
  return (
    <StepFade
      name={attempt.state}
      className={cn(SECTION, "flex flex-col gap-2")}
      data-testid="login-progress"
      data-login-state={attempt.state}
    >
      {attempt.state === "waiting-for-approval" ? (
        <>
          {/* Led by the same spinner the syncing state uses, so a wait looks
              like a wait wherever the popover shows one. */}
          <span className="flex items-start gap-2">
            <Loader2
              size={10}
              className="t-sync-spinner animate-spin mt-1 shrink-0 text-text-muted"
              aria-hidden="true"
            />
            <span className="min-w-0 text-text-muted">
              Waiting for approval in your browser…
            </span>
          </span>
          <span className="block rounded-sm bg-chip-bg px-2 py-1 text-center font-mono text-crumb tracking-widest text-text">
            {attempt.userCode}
          </span>
          <a
            href={attempt.verificationUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={SECONDARY_ACTION}
          >
            Reopen the approval page
          </a>
          {/* Closing the popover must not abandon a device approval the user is
              still completing in the other tab — cancelling is deliberate. */}
          <button type="button" className={QUIET_ACTION} onClick={onCancel}>
            Cancel sign-in
          </button>
        </>
      ) : null}

      {SETTLED_LOGIN_STATES.includes(attempt.state) ? (
        <>
          <span className="flex items-start gap-2">
            <TriangleAlert
              size={10}
              className="mt-1 shrink-0 text-warning"
              aria-hidden="true"
            />
            <span
              className="min-w-0 text-text-muted wrap-anywhere"
              data-testid="login-outcome"
            >
              {attempt.error ?? SETTLED_LOGIN_MESSAGES[attempt.state]}
            </span>
          </span>
          <button type="button" className={PRIMARY_ACTION} onClick={onRetry}>
            Try again
          </button>
          <button type="button" className={QUIET_ACTION} onClick={onDismiss}>
            Dismiss
          </button>
        </>
      ) : null}
    </StepFade>
  );
}

/** Attempt states that are over, and the wording each gets when the service
 * offered no message of its own. */
export const LOGIN_INTERRUPTED_MESSAGE =
  "This machine no longer has that sign-in — it was interrupted. Start again to sign in.";

/**
 * The attempt as it now stands, when the machine has answered that it has none.
 */
function interrupted(
  view: LoginAttemptView | undefined,
  error: unknown,
): LoginAttemptView | undefined {
  if (!view || !isForgottenLogin(error)) return undefined;
  return { ...view, state: "failed", error: LOGIN_INTERRUPTED_MESSAGE };
}

const SETTLED_LOGIN_MESSAGES: Partial<
  Record<LoginAttemptView["state"], string>
> = {
  failed: "Sign-in failed.",
  expired: "The sign-in request expired.",
  cancelled: "Sign-in cancelled.",
};

const SETTLED_LOGIN_STATES = Object.keys(
  SETTLED_LOGIN_MESSAGES,
) as LoginAttemptView["state"][];

/**
 * The dot overlaid on the account icon, for the states that carry information:
 * a run in flight, a failure, a machine that has never synced. An up-to-date
 * machine is the resting case and carries nothing, so the badge means something
 * whenever it is lit.
 *
 * It is decorative — the trigger's accessible name already carries the same
 * state in words — so it is hidden from assistive technology. The spinner is
 * silenced under
 * `prefers-reduced-motion` by the stylesheet's `.t-sync-spinner` rule, the same
 * way the board's other animations opt out; the state stays legible from the
 * indicator's colour and from the popover.
 */
function SyncIndicator({ state }: { state: AccountState }) {
  // A signed-out machine has no sync to report, so it carries no badge at all.
  if (state === "logged-out" || state === "unknown") return null;

  // Nor does a machine that is simply up to date: success is the resting state,
  // and a badge that is almost always lit says nothing when it matters. Only
  // the states that carry information — a run in flight, a failure, a machine
  // that has never synced — mark the avatar.
  if (state === "synced") return null;

  const base =
    "absolute -bottom-0.5 -right-0.5 inline-flex items-center justify-center rounded-full bg-surface";

  if (state === "syncing") {
    return (
      <span className={base} data-sync-indicator="syncing" aria-hidden="true">
        <Loader2
          size={10}
          className="t-sync-spinner animate-spin text-accent"
        />
      </span>
    );
  }

  if (state === "failed") {
    return (
      <span
        className={`${base} text-warning`}
        data-sync-indicator="failed"
        aria-hidden="true"
      >
        <TriangleAlert size={10} />
      </span>
    );
  }

  // What is left is a machine that is signed in but has never synced.
  return (
    <span
      className={`${base} size-2 bg-border-strong`}
      data-sync-indicator="idle"
      aria-hidden="true"
    />
  );
}

/**
 * The same state, restated inside the popover so the headline is anchored to a
 * colour rather than floating as a bare sentence. Decorative for the same
 * reason the trigger badge is: the wording beside it already says it.
 */
function StateDot({ state }: { state: AccountState }) {
  if (state === "syncing") {
    return (
      <Loader2
        size={10}
        className="t-sync-spinner animate-spin mt-1 shrink-0 text-text-muted"
        aria-hidden="true"
      />
    );
  }

  if (state === "failed") {
    return (
      <TriangleAlert
        size={10}
        className="mt-1 shrink-0 text-warning"
        aria-hidden="true"
      />
    );
  }

  return (
    <span
      className={cn(
        "mt-1.5 size-2 shrink-0 rounded-full",
        state === "synced" ? "bg-accent" : "bg-border-strong",
      )}
      aria-hidden="true"
    />
  );
}

/** The account states the menu renders, plus `unknown` before the first read. */
type AccountState = SyncStatusResponse["state"] | "unknown";

export interface AccountDescription {
  state: AccountState;
  /** Accessible name of the trigger: account plus its sync state in words. */
  triggerLabel: string;
  /** Display name, or the address when that is all the identity we have. */
  name?: string;
  /** The address, only when it is not already serving as the name. */
  email?: string;
  /** The popover's primary sync line. */
  headline: string;
  /** Secondary line: a failure message, or the retained last-success time. */
  detail?: string;
  /** Rendered AutoSync mode, or undefined when there is no mode worth showing. */
  autoSyncLabel?: string;
  /** Signed out with a sync server to sign in to. */
  canSignIn: boolean;
  /** Signed in, so this machine's token can be removed. */
  canSignOut: boolean;
}

/**
 * Split the recorded identity into its display parts. Login stores whatever it
 * could resolve — `name <email>`, a bare name, a bare address, or an id — so a
 * missing angle-bracket pair is normal, not malformed: the whole string then
 * leads on its own and there is no second line.
 */
function splitIdentity(identity: string | undefined): {
  name?: string;
  email?: string;
} {
  if (!identity) return {};
  const match = /^(.*?)\s*<([^>]+)>$/.exec(identity.trim());
  if (!match) return { name: identity };
  const [, name, email] = match;
  return name ? { name, email } : { name: email };
}

/**
 * Map a sync-status payload to everything the menu renders. Exported for direct
 * unit testing, and to keep the wording of each state in one place.
 *
 * The language never claims the machine is "up to date": EQNX cannot know
 * whether another machine has changes it has not published yet, so the menu
 * reports when it last synced and nothing stronger.
 */
export function describeAccount(
  status: SyncStatusResponse | undefined,
  now?: Date,
): AccountDescription {
  if (!status || !("state" in status)) return loading();

  const identity = splitIdentity(
    "identity" in status ? status.identity : undefined,
  );
  const autoSyncLabel =
    status.state === "logged-out" || status.autoSync === undefined
      ? undefined
      : status.autoSync
        ? "On"
        : "Off — manual sync only";
  const lastSynced =
    "lastSyncedAt" in status && status.lastSyncedAt
      ? `Last synced ${formatRelativeTime(status.lastSyncedAt, now)}`
      : undefined;

  const described = (
    fields: Omit<
      AccountDescription,
      "state" | "triggerLabel" | "name" | "email" | "canSignIn" | "canSignOut"
    > & {
      summary: string;
    },
  ): AccountDescription => {
    const { summary, ...rest } = fields;
    return {
      state: status.state,
      triggerLabel: `Account — ${summary}`,
      ...identity,
      autoSyncLabel,
      canSignIn:
        status.state === "logged-out" && Boolean(status.serverConfigured),
      canSignOut: status.state !== "logged-out",
      ...rest,
    };
  };

  const restore = status.state === "logged-out" ? undefined : status.restore;
  // Work that has not landed on this machine yet. Once it has, the field stays
  // behind as the settled description of the machine, and the runs that follow
  // are ordinary syncing rather than a restore still arriving.
  const arriving = restore?.phase === "ready" ? undefined : restore;
  const paused = status.state !== "logged-out" && status.autoSync === false;
  // What to tell someone whose recovery stalled. With automatic sync off there
  // is no retry coming, so promising one would be a lie.
  const retry = paused
    ? "Automatic sync is off on this machine; run eqnx sync on this machine to retry."
    : "Automatic sync will retry; run eqnx sync on this machine to retry now.";

  // A restore in flight — or one that died in flight — describes this machine
  // better than the policy that governs its *next* run, so those two states
  // are reported before sync policy is.
  if (arriving) {
    if (status.state === "failed")
      return described({
        summary: "restore interrupted",
        headline:
          arriving.phase === "documents"
            ? "Tasks arrived; document recovery was interrupted."
            : "Could not bring work onto this machine.",
        detail: `${status.lastError} · Check this machine’s connection. ${retry}`,
      });
    if (status.state === "syncing")
      return described({
        summary: "bringing work onto this machine",
        headline:
          arriving.phase === "documents"
            ? "Bringing documents onto this machine…"
            : "Bringing tasks onto this machine…",
        detail: "Signed in. Work is served by EQNX on this machine.",
      });
    // Partial recovery outranks the paused line: the tasks are usable but the
    // documents are not here, and that is the thing to act on.
    if (arriving.phase === "partial")
      return described({
        summary: "documents pending",
        headline: "Some documents are still waiting.",
        detail: `Your available tasks remain usable. ${retry}`,
      });
  }

  // Policy comes last among the settled states, and stands in front of
  // "ready": a machine that will not sync again on its own has not finished
  // recovering in any lasting sense, so it is never described as ready.
  if (paused)
    return described({
      summary: "sync paused",
      headline: "Sync is paused on this machine.",
      detail:
        "Run eqnx config set auto-sync true on this machine to resume automatic sync.",
    });

  // Signed in, nothing started yet: the sign-in landed but no run has reported
  // anything, so the honest thing is to say the work is still to come.
  if (arriving)
    return described({
      summary: "waiting for sync",
      headline: "Signed in. Waiting to bring work onto this machine.",
      detail: "Run eqnx sync on this machine if recovery does not start.",
    });

  if (restore && status.state === "synced")
    return described({
      summary: "work ready on this machine",
      headline:
        restore.taskCount === 0
          ? "Ready — no synced tasks in this account yet."
          : "Work is ready on this machine.",
      detail: lastSynced,
    });

  switch (status.state) {
    case "logged-out":
      return status.serverConfigured
        ? described({
            summary: "not signed in",
            headline: "Sign in to sync this machine's tasks.",
          })
        : described({
            summary: "Cloud Sync not configured",
            headline: "Cloud Sync is not configured on this machine.",
            // The state a freshly installed second machine lands in. Naming
            // the command is the whole difference between a dead end and a
            // next step, and it is the same one `eqnx login` prints.
            detail: "Run eqnx config set server-url <url> on this machine.",
          });
    case "never-synced":
      return described({
        summary: "not synced yet",
        headline: "Not synced yet.",
      });
    case "syncing":
      return described({
        summary: "syncing",
        headline: "Syncing…",
        // A run in flight does not invalidate the last success, so it stays
        // visible underneath.
        detail: lastSynced,
      });
    case "synced":
      return described({
        summary: `last synced ${formatRelativeTime(status.lastSyncedAt, now)}`,
        headline: lastSynced ?? "Last synced.",
      });
    case "failed":
      return described({
        summary: "sync failed",
        headline: "Last sync failed.",
        // The failure message first, but a prior success is still worth
        // knowing: it says how stale the local state actually is.
        detail: [status.lastError, lastSynced].filter(Boolean).join(" · "),
      });
    default:
      return loading();
  }
}

/**
 * The status read itself failed: the serving process is unreachable, or
 * refusing this browser. Nothing about the account can be claimed, and neither
 * signing in nor out would reach the machine that holds the credential, so
 * both are withheld rather than offered and failed. The task view the board
 * already fetched is untouched — this is one query going quiet, not a board
 * that has lost its connection.
 */
function unreachable(): AccountDescription {
  return {
    state: "unknown",
    triggerLabel: "Account — sync status unavailable",
    headline: "Cannot reach this machine’s sync status.",
    detail:
      "Check that EQNX is running on this machine, then reconnect. Your existing task view is still available.",
    canSignIn: false,
    canSignOut: false,
  };
}

/** Before the first status read there is nothing to say and nothing to act on. */
function loading(): AccountDescription {
  return {
    state: "unknown",
    triggerLabel: "Account",
    headline: "Loading…",
    canSignIn: false,
    canSignOut: false,
  };
}
