import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { formatRelativeTime } from "../format.ts";
import { HttpError } from "../lib/api.ts";
import { useCloudAccount } from "../lib/cloud-session.ts";

/**
 * The oldest successful read among what the page is showing, and whether a
 * newer one was tried and failed. "0:" until something has loaded.
 */
function readFreshness(client: QueryClient): string {
  let oldest = 0;
  let failed = false;
  for (const query of client.getQueryCache().findAll({ type: "active" })) {
    const { dataUpdatedAt, error } = query.state;
    if (dataUpdatedAt) {
      oldest = oldest ? Math.min(oldest, dataUpdatedAt) : dataUpdatedAt;
    }
    // A missing task or doc is an answer, not a failure to refresh.
    if (error && !(error instanceof HttpError && error.status < 500)) {
      failed = true;
    }
  }
  return `${oldest}:${failed ? "failed" : ""}`;
}

/** How long ago the page was read from the sync server. Nothing on a local board. */
export function CloudFreshness({
  failuresOnly = false,
}: {
  /** Where the page already says how old what it shows is. */
  failuresOnly?: boolean;
}) {
  const account = useCloudAccount();
  const client = useQueryClient();
  const subscribe = useCallback(
    (onChange: () => void) => client.getQueryCache().subscribe(onChange),
    [client],
  );
  const read = () => readFreshness(client);
  const [updatedAt, failed] = useSyncExternalStore(subscribe, read, read).split(
    ":",
  );

  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 15_000);
    return () => clearInterval(timer);
  }, []);

  if (!account || (updatedAt === "0" && !failed)) return null;
  if (failuresOnly && !failed) return null;
  const iso = new Date(Number(updatedAt)).toISOString();
  return (
    <p
      role="status"
      data-testid="cloud-freshness"
      className="pointer-events-auto m-0 text-meta text-subtle"
    >
      {failed ? (
        <>
          <span className="text-warning">Couldn’t refresh</span>
          {updatedAt === "0" ? "" : ` · from ${formatRelativeTime(iso)}`}{" "}
          <button
            type="button"
            className="cursor-pointer border-0 bg-transparent p-0 text-highlight hover:underline"
            onClick={() => void account.session.refresh()}
          >
            Try again
          </button>
        </>
      ) : (
        `Updated ${formatRelativeTime(iso)}`
      )}
    </p>
  );
}
