import type { TaskTimeline } from "@trace/core/browser";

/** A task's state without its decisions and questions: where it is, what's next. */
export const shortState = (
  state: TaskTimeline["state"],
): TaskTimeline["state"] =>
  state && { ...state, decisions: [], openQuestions: [] };
