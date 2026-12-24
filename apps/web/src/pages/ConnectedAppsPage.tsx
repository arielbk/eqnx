import { Unplug } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { AppHeader } from "../components/AppHeader.tsx";
import { ConfirmationDialog } from "../components/ui/ConfirmationDialog.tsx";
import { formatRelativeTime } from "../format.ts";
import {
  useConnectedApps,
  useDisconnectApp,
  type ConnectedApp,
} from "../lib/api.ts";

/** What an app may do, in the order that matters to whoever let it in. */
function describeAccess(scopes: readonly string[]): string {
  const read = scopes.includes("tasks:read");
  const write = scopes.includes("tasks:write");
  if (read && write) return "Can read and change tasks and docs";
  if (write) return "Can change tasks and docs";
  if (read) return "Can read tasks and docs";
  return "No access to tasks";
}

export function ConnectedAppsPage() {
  const apps = useConnectedApps();
  const disconnect = useDisconnectApp();
  const [asking, setAsking] = useState<{ app: ConnectedApp; open: boolean }>();

  return (
    <main className="mx-auto max-w-[972px] px-5 pb-16 wrap-anywhere md:px-14">
      <AppHeader bordered={false} />
      <div className="flex flex-col gap-2 pt-5 md:pt-12">
        <h1 className="m-0 text-list-title leading-[38px] font-bold tracking-[-0.02em] text-heading">
          Connected apps
        </h1>
        <p className="m-0 max-w-[600px] text-[14px] leading-[21px] text-text-muted">
          Apps you’ve let into your tasks. Disconnecting one ends its access; it
          can ask again.
        </p>
      </div>

      {apps.data ? (
        apps.data.length > 0 ? (
          <ul className="m-0 mt-8 list-none divide-y divide-line border-y border-line p-0">
            {apps.data.map((app) => (
              <li
                key={app.id}
                className="flex items-center justify-between gap-4 py-3"
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-row-title font-medium leading-5 text-text">
                    {app.name}
                  </span>
                  <span className="text-caption leading-[18px] text-text-muted">
                    {describeAccess(app.scopes)}
                  </span>
                  <span className="text-meta leading-4 text-subtle">
                    Connected {formatRelativeTime(app.connectedAt)} ·{" "}
                    {app.lastUsedAt
                      ? `last used ${formatRelativeTime(app.lastUsedAt)}`
                      : "never used"}
                  </span>
                </div>
                <button
                  type="button"
                  aria-label={`Disconnect ${app.name}`}
                  disabled={disconnect.isPending}
                  onClick={() => {
                    disconnect.reset();
                    setAsking({ app, open: true });
                  }}
                  className="t-control min-h-9 shrink-0 cursor-pointer rounded-control border border-border bg-surface px-3 text-caption text-text hover:border-border-strong disabled:cursor-wait disabled:opacity-60 [@media(hover:none)]:min-h-11"
                >
                  {disconnect.isPending && disconnect.variables === app.id
                    ? "Disconnecting…"
                    : "Disconnect"}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-8 text-caption text-text-muted">
            No apps are connected.
          </p>
        )
      ) : apps.isError ? (
        <p role="alert" className="mt-8 text-caption text-text-muted">
          Couldn’t load your connected apps.{" "}
          <button
            type="button"
            className="cursor-pointer text-highlight"
            onClick={() => void apps.refetch()}
          >
            Try again
          </button>
        </p>
      ) : (
        <p
          role="status"
          className="doc-loading mt-8 text-caption text-text-muted"
        >
          Loading…
        </p>
      )}

      {disconnect.isError ? (
        <p role="alert" className="mt-4 text-caption text-danger">
          Couldn’t disconnect {asking?.app.name}, so it still has access. Try
          again.
        </p>
      ) : null}
      <p className="mt-8">
        <Link
          to="/tasks"
          className="text-caption text-text-muted no-underline hover:text-heading hover:underline"
        >
          Back to tasks
        </Link>
      </p>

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
