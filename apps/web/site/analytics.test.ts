// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const posthog = vi.hoisted(() => ({ init: vi.fn(), capture: vi.fn() }));
vi.mock("posthog-js/dist/module.slim.no-external", () => ({ default: posthog }));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});
afterEach(() => vi.unstubAllGlobals());

async function visit(hostname: string, browser: object = {}) {
  vi.stubGlobal("location", { hostname });
  vi.stubGlobal("navigator", browser);
  const { startAnalytics, track } = await import("./analytics.ts");
  startAnalytics();
  track("github_opened", { from: "nav" });
  await vi.dynamicImportSettled();
}

test("eqnx.ai counts the visit without cookies or automatic capture", async () => {
  await visit("eqnx.ai");
  expect(posthog.init).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(/^phc_/),
    expect.objectContaining({
      api_host: "https://eu.i.posthog.com",
      cookieless_mode: "always",
      person_profiles: "never",
      autocapture: false,
      disable_session_recording: true,
    }),
  );
  expect(posthog.capture).toHaveBeenCalledExactlyOnceWith(
    "github_opened",
    { from: "nav" },
    expect.anything(),
  );
});

test.each([
  ["Do Not Track", "eqnx.ai", { doNotTrack: "1" }],
  ["Global Privacy Control", "eqnx.ai", { globalPrivacyControl: true }],
  ["a local build", "localhost", {}],
  ["a preview deploy", "abc.eqnx-site.pages.dev", {}],
])("%s sends nothing", async (_name, hostname, browser) => {
  await visit(hostname, browser);
  expect(posthog.init).not.toHaveBeenCalled();
  expect(posthog.capture).not.toHaveBeenCalled();
});
