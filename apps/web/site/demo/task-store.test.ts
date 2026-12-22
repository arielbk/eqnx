import { afterEach, describe, expect, it } from "vitest";
import { agentAfter } from "./agent-run-script.ts";
import { RECALL_TASKS } from "./recall.ts";
import { demoTask, demoTasks, STEPS } from "./task-store.ts";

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

describe("the other tasks", () => {
  it("are the ones the recall prompt can find", () => {
    expect(RECALL_TASKS.map(({ slug, title }) => [slug, title])).toEqual(
      demoTasks.map(({ slug, initial }) => [slug, initial.timeline.task.title]),
    );
  });

  it("move on without touching the checkout", () => {
    const other = demoTasks[1]!;
    other.setPinned(true);
    other.runNext("codex");
    expect(other.get().timeline.state?.nextStep).toContain("Count how many");
    expect(demoTask.get().runs).toHaveLength(0);

    other.reset();
    expect(other.get().runs).toHaveLength(0);
    expect(other.get().pinned).toBe(true);
    other.setPinned(false);
  });
});
