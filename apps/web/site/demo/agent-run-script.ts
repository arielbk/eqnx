import type { SessionTool } from "@trace/core/browser";
import { TOOL_LABELS } from "../../src/components/ToolMark.tsx";
import type { Step } from "./task-store.ts";

/** Never the agent that did the last step: any of them can pick the task up. */
const ROTATION: readonly SessionTool[] = ["claude", "codex", "cursor"];

export const agentAfter = (previous: SessionTool | undefined): SessionTool =>
  ROTATION[(previous ? ROTATION.indexOf(previous) + 1 : 0) % ROTATION.length]!;

/** What each beat of a run shows, in order, and for how long. */
export const BEATS = [
  { name: "pasted", hold: 1400 },
  { name: "read", hold: 1700 },
  { name: "building", hold: 1900 },
  // The task changes here, and the caption stays until the next run.
  { name: "updated", hold: Infinity },
] as const;

export type Beat = (typeof BEATS)[number]["name"];

export type Run = {
  step: Step;
  tool: SessionTool;
};

/** What the caption under the task says while an agent works on it. */
export function captionFor(
  { step, tool }: Run,
  beat: Beat,
  done: boolean,
): string {
  const agent = TOOL_LABELS[tool];
  switch (beat) {
    case "pasted":
      return `You paste the prompt into ${agent}.`;
    case "read":
      return `${agent} reads where you left off.`;
    case "building":
      return `${agent} builds ${step.what}.`;
    case "updated":
      return done
        ? `${agent} finished the plan.`
        : `${agent} updated the task. Next time it could be ${TOOL_LABELS[agentAfter(tool)]}.`;
  }
}
