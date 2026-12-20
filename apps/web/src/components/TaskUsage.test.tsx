// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import {
  addTokenTotals,
  emptyTokenTotals,
  type SessionTool,
  type TaskTimeline,
  type TaskTimelineItem,
} from "@trace/core/browser";
import { TaskUsage } from "./TaskUsage.tsx";

type SessionItem = Extract<TaskTimelineItem, { type: "session" }>;

afterEach(cleanup);

function session(
  name: string,
  createdAt: string,
  inputTokens: number,
  tool: SessionTool = "claude",
): SessionItem {
  return {
    type: "session",
    createdAt,
    sessionName: name,
    fromAnotherMachine: false,
    session: {
      id: name,
      transcriptPath: `/tmp/${name}.jsonl`,
      title: null,
      tool,
      model: null,
      taskId: "task-1",
      parentSessionId: null,
      origin: "root",
      subagentType: null,
      agentId: null,
      createdAt,
      updatedAt: "2026-10-25T01:00:00.000Z",
      tokenTotals: {
        inputTokens,
        outputTokens: 10,
        cacheReadInputTokens: 5_000,
        cacheCreationInputTokens: 0,
        totalTokens: inputTokens + 5_010,
      },
    },
  };
}

function timeline(items: SessionItem[]): TaskTimeline {
  return {
    task: {
      id: "task-1",
      title: "Test chart",
      slug: "test-chart",
      projectId: "project-1",
      projectRoot: "/tmp/example",
      projectSlug: "example",
      archivedAt: null,
      pinnedAt: null,
      createdAt: "2026-10-07T01:00:00.000Z",
    },
    items,
    lastActivityAt: "2026-10-25T01:00:00.000Z",
    tokenTotals: items.reduce(
      (totals, item) => addTokenTotals(totals, item.session.tokenTotals),
      emptyTokenTotals(),
    ),
  };
}

test("daily bars add fresh tokens by UTC session start date and expose exact counts", async () => {
  const user = userEvent.setup();
  render(
    <TaskUsage
      timeline={timeline([
        session("Recent work", "2026-10-12T01:00:00.000Z", 140),
        session(
          "A Codex session",
          "2026-10-07T19:00:00.000-04:00",
          380,
          "codex",
        ),
        session("A Claude session", "2026-10-07T01:00:00.000Z", 100),
        session("Later work", "2026-10-09T01:00:00.000Z", 2_500),
      ])}
    />,
  );

  const chart = screen.getByRole("list", {
    name: "Daily token usage by session start date (UTC)",
  });
  const bars = within(chart).getAllByRole("listitem");
  expect(bars).toHaveLength(3);
  expect(bars[0]).toHaveAccessibleName(
    "Oct 7, 2026 · 500 tokens · Claude: 110, Codex: 390",
  );
  expect(bars[1]).toHaveAccessibleName(
    "Oct 9, 2026 · 2,510 tokens · Claude: 2,510",
  );
  expect(bars[2]).toHaveAccessibleName(
    "Oct 12, 2026 · 150 tokens · Claude: 150",
  );
  await user.tab();
  expect(bars[0]).toHaveFocus();
});

test("the last session action targets the newest session by start date", async () => {
  const user = userEvent.setup();
  const onViewSession = vi.fn();
  render(
    <TaskUsage
      timeline={timeline([
        session("Newest", "2026-10-12T01:00:00.000Z", 140),
        session("Older", "2026-10-07T01:00:00.000Z", 100),
      ])}
      onViewSession={onViewSession}
    />,
  );

  await user.click(screen.getByRole("button", { name: "View session Newest" }));
  expect(onViewSession).toHaveBeenCalledWith("Newest");
});

test("one active day omits the chart and uses the inline sessions supplied by the page", () => {
  render(
    <TaskUsage
      timeline={timeline([
        session("Only session", "2026-10-07T01:00:00.000Z", 100),
      ])}
      onViewSession={vi.fn()}
    >
      <button type="button">Inline session</button>
    </TaskUsage>,
  );

  expect(screen.queryByRole("list", { name: /daily token usage/i })).toBeNull();
  expect(
    screen.getByRole("button", { name: "Inline session" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "View session Only session" }),
  ).toBeNull();
});
