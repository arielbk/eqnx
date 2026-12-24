import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { PHRASES } from "../sections/RecallPrompt.tsx";
import { matchTask, RECALL_TASKS } from "./recall.ts";

describe("matchTask", () => {
  test.each([
    ["let’s get back to that checkout thing", "checkout"],
    ["the stripe payment stuff", "checkout"],
    ["Where was I with the WIZARD?", "checkout"],
    ["webhook retries", "webhooks"],
    ["that thing that keeps retrying", "webhooks"],
    ["what happens when wifi drops", "offline"],
    ["sync conflicts", "offline"],
    ["the 429s", "limits"],
    ["rate limiting", "limits"],
  ])("%s", (text, id) => {
    expect(matchTask(text)?.id).toBe(id);
  });

  test.each([
    ["chekcout", "checkout"],
    ["webook", "webhooks"],
    ["ofline sync", "offline"],
    ["midleware", "limits"],
    ["webh", "webhooks"],
  ])("forgives %s", (text, id) => {
    expect(matchTask(text)?.id).toBe(id);
  });

  test.each(["", "   ", "let's get back to that thing", "dark mode", "the checkbox bug"])(
    "finds nothing for %j",
    (text) => {
      expect(matchTask(text)).toBeUndefined();
    },
  );

  test("the most words win", () => {
    expect(matchTask("retry the payment webhook")?.id).toBe("webhooks");
  });
});

test("titles are the demo workspace's own", () => {
  const seed = readFileSync(
    path.resolve(import.meta.dirname, "../../../../scripts/seed-demo-sandbox.ts"),
    "utf8",
  );
  for (const { title } of RECALL_TASKS) expect(seed).toContain(`"${title}"`);
});

test("there is one phrase for each task, and it finds that task", () => {
  expect(PHRASES.map(({ says }) => matchTask(says)?.id)).toEqual(
    RECALL_TASKS.map(({ id }) => id),
  );
});
