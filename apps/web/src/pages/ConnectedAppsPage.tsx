import { useMutation } from "@tanstack/react-query";
import { Trash2, Unplug } from "lucide-react";
import { useState } from "react";
import { AppHeader } from "../components/AppHeader.tsx";
import { ABOUT_URL, PRIVACY_URL } from "../components/CloudAccountMenu.tsx";
import { TextSwapLabel } from "../components/TextSwapLabel.tsx";
import { ThemeSwitch } from "../components/ThemeSwitch.tsx";
import { ConfirmationDialog } from "../components/ui/ConfirmationDialog.tsx";
import { Switch } from "../components/ui/Switch.tsx";
import { useClipboardCopy } from "../components/useClipboardCopy.ts";
import { formatLaneTime, formatRelativeTime } from "../format.ts";
import {
  useConnectedApps,
  useDisconnectApp,
  type ConnectedApp,
} from "../lib/api.ts";
import { useCloudAccount, type CloudAccount } from "../lib/cloud-session.ts";
import { SIGN_OUT_FAILED, useCloudSignOut } from "../lib/use-cloud-sign-out.ts";

const QUIET_ACTION =
  "-m-3 shrink-0 cursor-pointer rounded-sm border-0 bg-transparent p-3 text-[13px]/5 text-text-muted hover:text-heading focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-accent disabled:cursor-wait disabled:opacity-60";

const QUIET_LINK =
  "text-[13px]/[18px] text-text-muted! no-underline hover:text-heading!";

/** What an app may do, in the order that matters to whoever let it in. */
function describeAccess(scopes: readonly string[]): string {
  const read = scopes.includes("tasks:read");
  const write = scopes.includes("tasks:write");
  if (read && write) return "Can read and change tasks";
  if (write) return "Can change tasks";
  if (read) return "Can read tasks";
  return "No access to tasks";
}

/** The account: who is signed in, what they let in, and how the board looks. */
export function ConnectedAppsPage() {
  const account = useCloudAccount();
  const signOut = useCloudSignOut();
  const apps = useConnectedApps();
  const disconnect = useDisconnectApp();
  const [asking, setAsking] = useState<{ app: ConnectedApp; open: boolean }>();
  if (!account) return null;
  const { name, email } = account.user;

  return (
    <main className="mx-auto max-w-[972px] px-5 pb-16 wrap-anywhere md:px-14">
      <AppHeader bordered={false} />
      <div className="flex max-w-[620px] flex-col gap-10 pt-5 md:pt-12">
        <div>
          <div className="flex items-baseline justify-between gap-6">
            <div className="flex min-w-0 flex-col gap-1.5">
              <h1 className="m-0 text-[28px]/[34px] font-bold tracking-[-0.02em] text-heading">
                {name || email}
              </h1>
              {name && email ? (
                <p className="m-0 text-[14px]/[21px] text-text-muted">
                  {email}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              className={QUIET_ACTION}
              disabled={signOut.isPending}
              onClick={() => signOut.mutate()}
            >
              {signOut.isPending ? "Signing out…" : "Sign out"}
            </button>
          </div>
          {signOut.isError ? (
            <p role="alert" className="mt-2 mb-0 text-caption text-danger">
              {SIGN_OUT_FAILED}
            </p>
          ) : null}
        </div>

        <section aria-labelledby="connected-apps">
          <h2
            id="connected-apps"
            className="m-0 pb-2 text-[12px]/4 font-medium text-subtle"
          >
            Connected apps
          </h2>
          <div className="border-t border-line">
            {apps.data ? (
              apps.data.length > 0 ? (
                <ul className="m-0 list-none divide-y divide-line p-0">
                  {apps.data.map((app) => (
                    <li
                      key={app.id}
                      className="flex items-center gap-4 py-2.5 md:gap-6"
                    >
                      <div className="flex min-w-0 flex-1 flex-col md:flex-row md:items-center md:gap-6">
                        <span className="text-[14px]/5 text-text md:w-[140px] md:shrink-0">
                          {app.name}
                        </span>
                        <span className="min-w-0 text-[13px]/5 text-subtle md:flex-1">
                          {describeAccess(app.scopes)}
                        </span>
                      </div>
                      <LastUsed at={app.lastUsedAt} />
                      <button
                        type="button"
                        aria-label={`Disconnect ${app.name}`}
                        disabled={disconnect.isPending}
                        onClick={() => {
                          disconnect.reset();
                          setAsking({ app, open: true });
                        }}
                        className={QUIET_ACTION}
                      >
                        Disconnect
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <AddAnApp address={`${account.session.origin}/mcp`} />
              )
            ) : apps.isError ? (
              <p
                role="alert"
                className="m-0 py-2.5 text-[13px]/5 text-text-muted"
              >
                Couldn’t load your connected apps.{" "}
                <button
                  type="button"
                  className="cursor-pointer border-0 bg-transparent p-0 text-highlight hover:underline"
                  onClick={() => void apps.refetch()}
                >
                  Try again
                </button>
              </p>
            ) : (
              <p
                role="status"
                className="doc-loading m-0 py-2.5 text-[13px]/5 text-text-muted"
              >
                Loading…
              </p>
            )}
          </div>
          {disconnect.isError ? (
            <p role="alert" className="mt-2 mb-0 text-caption text-danger">
              Couldn’t disconnect {asking?.app.name}, so it still has access.
              Try again.
            </p>
          ) : null}
        </section>

        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <span className="text-[14px]/5 text-text">Theme</span>
          <div className="w-60 shrink-0">
            <ThemeSwitch />
          </div>
        </div>

        <UsageSetting account={account} />
        <DeleteAccount account={account} />

        <div className="flex gap-6">
          <a href={ABOUT_URL} className={QUIET_LINK}>
            About EQNX
          </a>
          <a href={PRIVACY_URL} className={QUIET_LINK}>
            Privacy policy
          </a>
        </div>
      </div>

      <ConfirmationDialog
        open={asking?.open ?? false}
        onOpenChange={(open) =>
          setAsking((current) => current && { ...current, open })
        }
        title={`Disconnect ${asking?.app.name}?`}
        description="It loses access to your tasks and docs. What it already saved stays."
        icon={<Unplug size={16} aria-hidden="true" />}
        confirmLabel="Disconnect"
        onConfirm={() => asking && disconnect.mutate(asking.app.id)}
      />
    </main>
  );
}

function UsageSetting({ account }: { account: CloudAccount }) {
  const change = useMutation({
    mutationFn: (counted: boolean) => account.session.setUsageCounted(counted),
  });
  const counted = change.isPending
    ? change.variables
    : account.user.usageCounted;
  return (
    <div>
      <div className="flex items-start justify-between gap-6">
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor="usage-counted" className="text-[14px]/5 text-text">
            Count how I use EQNX
          </label>
          <p id="usage-counted-note" className="m-0 text-[13px]/5 text-subtle">
            Counts things like opening a task or syncing, under a random id.
            Never what your tasks and docs say.
          </p>
        </div>
        <Switch
          id="usage-counted"
          aria-describedby="usage-counted-note"
          checked={counted}
          disabled={change.isPending}
          onCheckedChange={(next) => change.mutate(next)}
        />
      </div>
      {change.isError ? (
        <p role="alert" className="mt-2 mb-0 text-caption text-danger">
          Couldn’t change this setting. Try again.
        </p>
      ) : null}
    </div>
  );
}

function DeleteAccount({ account }: { account: CloudAccount }) {
  const [asking, setAsking] = useState(false);
  const remove = useMutation({
    mutationFn: () => account.session.deleteAccount(),
  });
  return (
    <div>
      <div className="flex items-start justify-between gap-6">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-[14px]/5 text-text">Delete account</span>
          <p className="m-0 text-[13px]/5 text-subtle">
            Removes your account and everything synced to it.
          </p>
        </div>
        <button
          type="button"
          aria-label="Delete account"
          className={QUIET_ACTION}
          disabled={remove.isPending}
          onClick={() => {
            remove.reset();
            setAsking(true);
          }}
        >
          {remove.isPending ? "Deleting…" : "Delete"}
        </button>
      </div>
      {remove.isError ? (
        <p role="alert" className="mt-2 mb-0 text-caption text-danger">
          Couldn’t delete your account. Check your connection and try again.
        </p>
      ) : null}
      <ConfirmationDialog
        open={asking}
        onOpenChange={setAsking}
        title="Delete your account?"
        description="Your account, its tasks and docs, and every connected app are removed from EQNX Cloud. This can’t be undone. Tasks and docs on your computers stay there."
        icon={<Trash2 size={16} aria-hidden="true" />}
        confirmLabel="Delete account"
        onConfirm={() => remove.mutate()}
      />
    </div>
  );
}

function LastUsed({ at }: { at: string | null }) {
  const label = at ? `Last used ${formatRelativeTime(at)}` : "Never used";
  return (
    <span
      title={label}
      className="min-w-8 shrink-0 text-right font-mono text-[11px]/5 text-text-muted"
    >
      <span aria-hidden="true">{at ? formatLaneTime(at) : "never"}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

function AddAnApp({ address }: { address: string }) {
  const { copied, copy } = useClipboardCopy();
  return (
    <div className="flex flex-col gap-1 py-2.5">
      <p className="m-0 text-[13px]/5 text-subtle">
        Add this address as a connector in Claude or ChatGPT to use your tasks
        there.
      </p>
      <div className="flex items-center justify-between gap-6">
        <code className="min-w-0 font-mono text-[13px]/5 text-text">
          {address}
        </code>
        <button
          type="button"
          aria-label="Copy the address"
          className={QUIET_ACTION}
          onClick={() => void copy(address)}
        >
          <TextSwapLabel value={copied ? "Copied" : "Copy"} />
        </button>
      </div>
    </div>
  );
}
