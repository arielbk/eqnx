import type { TaskSummary, TaskTimeline } from "@trace/core/browser";

export const plain = (html = "") => html.replace(/<[^>]+>/g, "");

/** The demo workspace as the app's own task list has it, newest first. */
export const summarize = (timelines: readonly TaskTimeline[]): TaskSummary[] =>
  timelines
    .map(({ task, tokenTotals, lastActivityAt, state }) => ({
      ...task,
      lastActivityAt,
      nextStep: plain(state?.nextStep),
      tokenTotals,
      agentTools: [],
      hasDocs: true,
    }))
    .sort(
      (a, b) =>
        Number(b.pinnedAt !== null) - Number(a.pinnedAt !== null) ||
        Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt),
    );
