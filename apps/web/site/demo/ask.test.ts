import { afterEach, describe, expect, it } from "vitest";
import { ask, DEFAULT_PROMPT } from "./ask.ts";
import { demoTasks } from "./task-store.ts";

const names = (prompt: string, answering?: boolean) =>
  ask(prompt, answering).jobs.map(({ name }) => name);
const finish = (prompt: string) =>
  ask(prompt).jobs.forEach(({ task }) => task.runNext("claude"));

afterEach(() => demoTasks.forEach((task) => task.reset()));

describe("ask", () => {
  it("starts on every task but the blocked one", () => {
    const reply = ask(DEFAULT_PROMPT);
    expect(reply.did).toBe("Read 4 open tasks");
    expect(reply.jobs.map(({ name }) => name)).toEqual([
      "Checkout wizard",
      "Webhook retries",
      "Rate limiting",
    ]);
  });

  it("leaves archived tasks alone", () => {
    demoTasks[0]!.setArchived(true);
    expect(names(DEFAULT_PROMPT)).not.toContain("Checkout wizard");
  });

  it("finds one task from a vague description", () => {
    expect(names("where was I with the 429s?")).toEqual(["Rate limiting"]);
  });

  it("asks before the blocked task, and starts once it is answered", () => {
    expect(ask("the offline thing")).toMatchObject({ asks: true, jobs: [] });
    expect(names("count it as zero", true)).toEqual(["Offline sync"]);
    expect(names("count it as zero")).toEqual([]);
  });

  it("runs out of work, asks for the decision, and can start over", () => {
    for (let i = 0; i < 3; i++) finish(DEFAULT_PROMPT);
    expect(ask(DEFAULT_PROMPT)).toMatchObject({ asks: true, jobs: [] });
    expect(ask("start over").startOver).toBe(true);
  });

  it("says so when nothing matches", () => {
    expect(ask("dark mode").says[0]).toContain("can’t find");
    expect(ask("eqnx setup").says[0]).toContain("your own terminal");
  });
});
