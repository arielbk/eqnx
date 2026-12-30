// Anonymous visit counts for eqnx.ai. This file is everything the page measures.
//
// No cookies, nothing stored in the browser, no recordings, no automatic click
// tracking. PostHog (EU) gets a page view and the events in `SiteEvents`. Each
// carries the usual browser details: address, referrer, browser, OS, screen
// size, language and timezone.
//
// Nothing loads away from eqnx.ai, or when the browser asks not to be tracked.
// The board has no part in this. The hosted one counts a few things of its own,
// in src/lib/usage.ts, and the local one nothing. PRIVACY.md describes it all.
import type { PostHog } from "posthog-js/dist/module.slim.no-external";

/** PostHog's public, write-only project key. */
const KEY = "phc_p2JZxj5orbSJdtzGzQXvNhiXr6nwL7wCHTq6YKzBkVrb";
const API_HOST = "https://eu.i.posthog.com";

type SiteEvents = {
  install_command_copied: { from: "hero" | "closer" };
  app_opened: { from: "nav" };
  github_opened: { from: "nav" | "footer" };
};

let client: Promise<PostHog | null> | null = null;

/** Called once, in the browser. Until then, and when off, `track` does nothing. */
export function startAnalytics(): void {
  // Checked here because cookieless mode ignores PostHog's own `respect_dnt`.
  const optedOut =
    navigator.doNotTrack === "1" ||
    (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl ===
      true;
  if (client || optedOut || location.hostname !== "eqnx.ai") return;
  // Analytics must never break the page, so a failed load is ignored.
  client = load().catch(() => null);
}

export function track<Name extends keyof SiteEvents>(
  name: Name,
  properties: SiteEvents[Name],
): void {
  void client?.then((posthog) =>
    // Most of these leave the page, so they can't wait for the next batch.
    posthog?.capture(name, properties, {
      send_instantly: true,
      transport: "sendBeacon",
    }),
  );
}

async function load(): Promise<PostHog> {
  // Its own chunk, so the page never waits for it.
  const { default: posthog } = await import(
    "posthog-js/dist/module.slim.no-external"
  );
  posthog.init(KEY, {
    api_host: API_HOST,
    defaults: "2026-08-30",
    cookieless_mode: "always",
    person_profiles: "never",
    capture_pageview: true, // one page, so no history tracking
    capture_pageleave: false,
    capture_performance: false,
    capture_exceptions: false,
    autocapture: false,
    rageclick: false,
    capture_dead_clicks: false,
    capture_heatmaps: false,
    disable_session_recording: true,
    disable_surveys: true,
    advanced_disable_flags: true,
    disable_external_dependency_loading: true,
  });
  return posthog;
}
