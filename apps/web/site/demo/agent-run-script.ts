import type { SessionTool } from "@trace/core/browser";
import { TOOL_LABELS } from "../../src/components/ToolMark.tsx";
import type { STEPS } from "./task-store.ts";

type Step = (typeof STEPS)[number];

/** Never the agent that did the last step: any of them can pick the task up. */
const ROTATION: readonly SessionTool[] = ["claude", "codex", "cursor"];

export const agentAfter = (previous: SessionTool | undefined): SessionTool =>
  ROTATION[(previous ? ROTATION.indexOf(previous) + 1 : 0) % ROTATION.length]!;

/** What each beat of a run shows, in order, and for how long. */
export const BEATS = [
  { name: "open", hold: 600 },
  { name: "pasted", hold: 1000 },
  { name: "read", hold: 1200 },
  { name: "building", hold: 1600 },
  { name: "built", hold: 900 },
  { name: "updated", hold: 2600 },
] as const;

export type Beat = (typeof BEATS)[number]["name"];

export const reached = (beat: Beat, now: Beat) =>
  BEATS.findIndex(({ name }) => name === now) >=
  BEATS.findIndex(({ name }) => name === beat);

/** The doc each slice needs beside the state, and how it ended. */
const SLICES: Record<string, { doc: string; tests: number }> = {
  "payment-step": { doc: "handoff-2026-07-03.md", tests: 41 },
  "confirmation-step": { doc: "checkout-wizard.tasks.md", tests: 47 },
  "abandonment-telemetry": { doc: "checkout-wizard.prd.md", tests: 52 },
};

export type Run = {
  step: Step;
  tool: SessionTool;
  /** Who wrote the state this agent starts from, once that is another agent. */
  previous: SessionTool | undefined;
};

export function linesFor({ step, previous }: Run) {
  const { doc, tests } = SLICES[step.slice]!;
  const state = previous
    ? `${TOOL_LABELS[previous]}’s state.md`
    : "state.md";
  return {
    read: `Read ${state} and ${doc}`,
    building: `Building ${step.slice}`,
    built: `${step.slice} merged, ${tests} tests pass`,
    updated: "Updated state.md and the plan",
  };
}

export function captionFor(run: Run, beat: Beat): string {
  const agent = TOOL_LABELS[run.tool];
  if (reached("updated", beat))
    return `The page now says what ${agent} did, and what comes next.`;
  if (reached("read", beat))
    return `${agent} reads what EQNX kept, then does the next step.`;
  return `The prompt goes into any agent. This time it’s ${agent}.`;
}
