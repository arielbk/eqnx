import type { SessionTool } from "@trace/core/browser";
import { TOOL_LABELS } from "../../src/components/ToolMark.tsx";
import { reached, type Beat, type Run } from "./agent-run-script.ts";

/** Where on the demo the guide points. */
export type Spot = "re-enter" | "terminal" | "next" | "project";

export type Hint = {
  spot: Spot;
  title: string;
  text: string;
  /** Explains itself, without being pointed at. */
  auto?: boolean;
  /** Offers to put the task back to where it began. */
  startOver?: boolean;
};

/** The one thing worth explaining right now. */
export function hintFor({
  run,
  beat,
  seen,
  done,
  archived,
  nextAgent,
  askedForProject,
}: {
  /** The run on screen, if any. */
  run: Run | null;
  beat: Beat;
  /** The visitor has put away what this run ended with. */
  seen: boolean;
  done: boolean;
  archived: boolean;
  nextAgent: SessionTool;
  /** The project whose tasks the visitor asked for. */
  askedForProject?: string;
}): Hint {
  if (run && !reached("updated", beat)) {
    const agent = TOOL_LABELS[run.tool];
    return reached("read", beat)
      ? {
          spot: "terminal",
          title: `${agent} catches up`,
          text: "It reads what EQNX kept, then does the next step.",
          auto: true,
        }
      : {
          spot: "terminal",
          title: "The prompt goes into any agent",
          text: `This time it’s ${agent}.`,
          auto: true,
        };
  }
  if (askedForProject)
    return {
      spot: "project",
      title: askedForProject,
      text: "In the app, this opens every task in the project.",
      auto: true,
    };
  if (done)
    return {
      spot: "next",
      title: "The plan is done",
      text: "Every step is on the task, and so is what to do now.",
      auto: run !== null && !seen,
      startOver: true,
    };
  if (run && !seen)
    return {
      spot: "next",
      title: "The page is up to date",
      text: `Press Re-enter again and ${TOOL_LABELS[nextAgent]} takes it from here.`,
      auto: true,
    };
  if (archived)
    return {
      spot: "re-enter",
      title: "Archived",
      text: "Re-enter brings the task back, and so does the menu.",
    };
  return {
    spot: "re-enter",
    title: "Hand this task to an agent",
    text: "Re-enter copies a prompt you can paste into any of them. Press it to watch one pick the task up.",
  };
}
