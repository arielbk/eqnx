// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://app.eqnx.ai/tasks"}
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  CloudAccountContext,
  CloudSession,
  type CloudAccount,
} from "./cloud-session.ts";
import { useBoardUsage, useCountUsage } from "./usage.ts";

const ada: CloudAccount = {
  session: new CloudSession("https://sync.test"),
  user: { id: "account-1", name: "Ada", email: "ada@example.com", usageCounted: true },
};
const optedOut = { ...ada, user: { ...ada.user, usageCounted: false } };
const send = vi.fn(async () => new Response("{}"));

beforeEach(() => {
  vi.stubGlobal("fetch", send);
  vi.stubEnv("VITE_USAGE_ORIGIN", "https://usage.test");
  vi.stubEnv("VITE_USAGE_KEY", "phc_test");
});
afterEach(() => {
  cleanup();
  send.mockClear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const name of ["doNotTrack", "globalPrivacyControl"])
    Reflect.deleteProperty(navigator, name);
});

const sent = () =>
  (send.mock.calls as unknown as [string, RequestInit][]).map(
    ([, init]) => JSON.parse(String(init.body)) as Record<string, unknown>,
  );
const events = () => sent().map(({ event }) => event);

function openBoard(
  account: CloudAccount | null = ada,
  props: { task?: string; doc?: string } = {},
) {
  return renderHook(
    ({ task, doc }: { task?: string; doc?: string }) => {
      useBoardUsage(task, doc);
      return useCountUsage();
    },
    {
      initialProps: props,
      // StrictMode runs effects twice, which must not count twice.
      reactStrictMode: true,
      wrapper: ({ children }: { children: ReactNode }) => (
        <CloudAccountContext value={account}>{children}</CloudAccountContext>
      ),
    },
  );
}

test("opening the board, a task and its docs each count once", () => {
  const { rerender } = openBoard();
  rerender({ task: "secret-task" });
  rerender({ task: "secret-task", doc: "plan.md" });
  rerender({ task: "secret-task" });
  expect(events()).toEqual(["board_opened", "task_opened", "doc_viewed"]);
  rerender({});
  rerender({ task: "secret-task" });
  expect(events().at(-1)).toBe("task_opened");
  expect(events()).toHaveLength(4);
});

test("an event is its name, the time and the account's id", () => {
  openBoard(ada, { task: "secret-task", doc: "plan.md" });
  for (const event of sent()) {
    expect(event).toEqual({
      api_key: "phc_test",
      event: expect.any(String),
      distinct_id: "account-1",
      timestamp: expect.any(String),
      properties: { $process_person_profile: false, $geoip_disable: true },
    });
  }
  expect(send).toHaveBeenCalledWith(
    "https://usage.test/i/v0/e/",
    expect.objectContaining({ credentials: "omit", keepalive: true }),
  );
});

test("a tab left open counts again when it is used another day", () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 30, 12) });
  openBoard();
  const comeBack = () =>
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
  comeBack();
  expect(events()).toEqual(["board_opened"]);
  vi.setSystemTime(new Date(2026, 11, 31, 9));
  comeBack();
  expect(events()).toEqual(["board_opened", "board_opened"]);
});

test.each([
  ["the local board", null, {}, {}],
  ["an account with counts turned off", optedOut, {}, {}],
  ["Do Not Track", ada, { doNotTrack: "1" }, {}],
  ["Global Privacy Control", ada, { globalPrivacyControl: true }, {}],
  ["a build without a key", ada, {}, { VITE_USAGE_KEY: "" }],
])("%s sends nothing", (_name, account, browser, env) => {
  for (const [name, value] of Object.entries(browser))
    Object.defineProperty(navigator, name, { value, configurable: true });
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  const { result } = openBoard(account, { task: "a", doc: "b" });
  result.current("task_archived");
  expect(send).not.toHaveBeenCalled();
});

test("a failure to send is ignored", async () => {
  send.mockRejectedValueOnce(new Error("blocked"));
  openBoard();
  await Promise.resolve();
  expect(send).toHaveBeenCalledOnce();
});
