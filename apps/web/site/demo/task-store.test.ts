import { afterEach, describe, expect, it } from "vitest";
import { agentAfter } from "./agent-run-script.ts";
import { demoTask, STEPS } from "./task-store.ts";

afterEach(() => demoTask.reset());

describe("demoTask", () => {
  it("stops at the end of the plan", () => {
    for (let i = 0; i <= STEPS.length; i++) demoTask.runNext("codex");
    expect(demoTask.get().runs).toHaveLength(STEPS.length);
    expect(demoTask.nextStep()).toBeUndefined();
  });

  it("brings an archived task back when an agent picks it up", () => {
    demoTask.setArchived(true);
    demoTask.runNext("claude");
    expect(demoTask.get().archived).toBe(false);
  });
});

it("hands the task to a different agent than the last one", () => {
  expect(agentAfter(undefined)).toBe("claude");
  expect(agentAfter("codex")).toBe("cursor");
  expect(agentAfter("cursor")).toBe("claude");
});
