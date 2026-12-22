import type { TaskSummary, TaskTimeline } from "@trace/core/browser";

const plain = (html = "") => html.replace(/<[^>]+>/g, "");

/** The demo workspace as the app's own sidebar lists it. */
export const sidebarTasks = (
  timelines: readonly TaskTimeline[],
): TaskSummary[] =>
  timelines.map(({ task, tokenTotals, lastActivityAt, state }) => ({
    ...task,
    // The app would list it on another page; here it stays within reach.
    archivedAt: null,
    lastActivityAt,
    nextStep: plain(state?.nextStep),
    tokenTotals,
    agentTools: [],
    hasDocs: true,
  }));
