import { useEffect, useRef } from "react";
import { useCloudAccount } from "./cloud-session.ts";

// Usage counts for the hosted board at app.eqnx.ai, sent to PostHog (EU).
// `UsageEvent` is everything the board measures; PRIVACY.md describes it.
//
// An event is its name, the time and the account's random id. It takes no
// properties, so no title, doc name or address can get into one. PostHog's own
// library is left out because it adds the page address, which names tasks.
//
// The local board has no cloud account and is built without a key, so it never
// sends anything.
export type UsageEvent =
  | "board_opened"
  | "task_opened"
  | "doc_viewed"
  | "task_archived";

function countUsage(accountId: string, event: UsageEvent): void {
  const origin = import.meta.env.VITE_USAGE_ORIGIN as string | undefined;
  const key = import.meta.env.VITE_USAGE_KEY as string | undefined;
  if (!origin || !key || location.hostname !== "app.eqnx.ai") return;
  const { doNotTrack, globalPrivacyControl } = navigator as Navigator & {
    globalPrivacyControl?: boolean;
  };
  if (doNotTrack === "1" || globalPrivacyControl === true) return;
  // Counting must never break the board, so a failure is ignored.
  void fetch(`${origin}/i/v0/e/`, {
    method: "POST",
    credentials: "omit",
    keepalive: true,
    body: JSON.stringify({
      api_key: key,
      event,
      distinct_id: accountId,
      timestamp: new Date().toISOString(),
      properties: { $process_person_profile: false, $geoip_disable: true },
    }),
  }).catch(() => {});
}

/** The signed-in account's id, unless it has turned usage counts off. */
function useCountedAccount(): string | undefined {
  const user = useCloudAccount()?.user;
  return user?.usageCounted ? user.id : undefined;
}

/** Counts an event for the signed-in account, and does nothing without one. */
export function useCountUsage(): (event: UsageEvent) => void {
  const accountId = useCountedAccount();
  return (event) => {
    if (accountId) countUsage(accountId, event);
  };
}

/** Counts opening the board, and each task and doc opened on it. */
export function useBoardUsage(taskRef?: string, docPath?: string): void {
  const accountId = useCountedAccount();

  // A tab can stay open for weeks, so coming back on another day counts too.
  const lastDay = useRef("");
  useEffect(() => {
    if (!accountId) return;
    const opened = () => {
      const today = new Date().toDateString();
      if (document.visibilityState !== "visible" || lastDay.current === today)
        return;
      lastDay.current = today;
      countUsage(accountId, "board_opened");
    };
    opened();
    document.addEventListener("visibilitychange", opened);
    return () => document.removeEventListener("visibilitychange", opened);
  }, [accountId]);

  const lastTask = useRef<string>(undefined);
  useEffect(() => {
    if (accountId && taskRef && lastTask.current !== taskRef)
      countUsage(accountId, "task_opened");
    lastTask.current = taskRef;
  }, [accountId, taskRef]);

  const doc = taskRef && docPath ? `${taskRef}/${docPath}` : undefined;
  const lastDoc = useRef<string>(undefined);
  useEffect(() => {
    if (accountId && doc && lastDoc.current !== doc)
      countUsage(accountId, "doc_viewed");
    lastDoc.current = doc;
  }, [accountId, doc]);
}
