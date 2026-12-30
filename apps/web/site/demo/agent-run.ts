import { useEffect, useState } from "react";
import { HOLD } from "./agent-run-script.ts";
import type { DemoTask } from "./task-store.ts";

/**
 * A closed session, the prompt on its way, the prompt sent, the agent's answer,
 * and the agent at work.
 */
export type Phase = "ended" | "copied" | "prompt" | "answer" | "working";

/**
 * The agent's side of the hero, one press at a time. The first press starts a
 * new session, which rests on the agent's answer. The next one lets the agent
 * finish the step, and only that changes the task.
 */
export function useAgentRun(demoTask: DemoTask) {
  const [phase, setPhase] = useState<Phase>("ended");

  // Whoever moves the task on, here or further down the page, the session that
  // did it is over. What this one was about to do is no longer next.
  useEffect(() => {
    let { runs } = demoTask.get();
    return demoTask.subscribe(() => {
      const now = demoTask.get().runs;
      if (now === runs) return;
      runs = now;
      setPhase("ended");
    });
  }, [demoTask]);

  useEffect(() => {
    if (phase === "ended" || phase === "answer") return;
    const timer = window.setTimeout(() => {
      if (phase === "copied") setPhase("prompt");
      else if (phase === "prompt") setPhase("answer");
      else demoTask.runNext("claude");
    }, HOLD[phase]);
    return () => window.clearTimeout(timer);
  }, [phase, demoTask]);

  return {
    phase,
    /** Pressed halfway, whatever is under way just carries on. */
    press() {
      if (phase === "ended") setPhase("copied");
      // With the plan done, there is nothing left to work on.
      if (phase === "answer" && demoTask.nextStep()) setPhase("working");
    },
  };
}
