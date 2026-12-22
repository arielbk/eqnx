import type { SessionTool } from "@trace/core/browser";
import { TOOL_LABELS } from "../../src/components/ToolMark.tsx";
import type { Step } from "./task-store.ts";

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
  // It stays here, with what it did still on screen, until the next run.
  { name: "rest", hold: Infinity },
] as const;

export type Beat = (typeof BEATS)[number]["name"];

export const reached = (beat: Beat, now: Beat) =>
  BEATS.findIndex(({ name }) => name === now) >=
  BEATS.findIndex(({ name }) => name === beat);

export type Run = {
  step: Step;
  tool: SessionTool;
  /** Who wrote the state this agent starts from, once that is another agent. */
  previous: SessionTool | undefined;
};

export function linesFor({ step, previous }: Run) {
  const state = previous ? `${TOOL_LABELS[previous]}’s state.md` : "state.md";
  return {
    read: `Read ${state} and ${step.doc}`,
    building: `Building ${step.slice}`,
    built: `${step.slice} merged, ${step.tests} tests pass`,
    updated: `Updated ${step.updates}`,
  };
}
