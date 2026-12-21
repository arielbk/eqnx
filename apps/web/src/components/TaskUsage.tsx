import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import {
  costFromSessions,
  freshTokenTotal,
  type SessionTool,
  type TaskTimeline,
  type TaskTimelineItem,
} from "@trace/core/browser";
import { formatTokensCompact, formatUsd } from "../format.ts";
import { Reveal, TaskSection } from "./TaskSection.tsx";
import { TOOL_LABELS } from "./ToolMark.tsx";

type SessionItem = Extract<TaskTimelineItem, { type: "session" }>;

type UsageDay = {
  date: number;
  tokens: number;
  byTool: Map<SessionTool, number>;
};

const DAY_MS = 86_400_000;
const shortDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
});
const fullDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
  year: "numeric",
});
const tokenCount = new Intl.NumberFormat("en-US");
function sessionUsage(items: TaskTimeline["items"]) {
  const sessions: SessionItem["session"][] = [];
  const byDay = new Map<number, UsageDay>();

  for (const item of items) {
    if (item.type !== "session") continue;
    const { session } = item;
    sessions.push(session);
    const time = Date.parse(session.createdAt);
    if (!Number.isFinite(time)) continue;
    // Session totals are attributed entirely to their UTC start date.
    const date = Math.floor(time / DAY_MS) * DAY_MS;
    const tokens = freshTokenTotal(session.tokenTotals);
    const day = byDay.get(date) ?? { date, tokens: 0, byTool: new Map() };
    day.tokens += tokens;
    day.byTool.set(session.tool, (day.byTool.get(session.tool) ?? 0) + tokens);
    byDay.set(date, day);
  }

  return {
    days: [...byDay.values()].sort((a, b) => a.date - b.date),
    cost: costFromSessions(sessions),
  };
}

function usageDateRange(days: UsageDay[]) {
  const first = days[0]?.date;
  const last = days.at(-1)?.date;
  if (first === undefined || last === undefined) return null;
  if (first === last) return shortDate.format(first);
  if (new Date(first).getUTCFullYear() !== new Date(last).getUTCFullYear()) {
    return fullDate.formatRange(first, last);
  }
  return shortDate.formatRange(first, last);
}

export function TaskUsage({ timeline }: { timeline: TaskTimeline }) {
  const [open, setOpen] = useState(false);
  const { days, cost } = sessionUsage(timeline.items);
  const totals = timeline.tokenTotals;
  const total = freshTokenTotal(totals);
  const range = usageDateRange(days);
  const coverage =
    cost.unpricedSessions > 0
      ? `${cost.pricedSessions} of ${cost.pricedSessions + cost.unpricedSessions} sessions priced`
      : null;

  return (
    <TaskSection
      title="Usage"
      action={{
        label: open ? "Hide" : "Details",
        expanded: open,
        onClick: () => setOpen(!open),
      }}
    >
      <div className="flex items-center gap-5 py-2.5">
        <p className="m-0 flex-1 whitespace-nowrap text-[14px] leading-5 text-text">
          <span className="sr-only">Total </span>
          <span
            className="font-mono text-[13px] tabular-nums"
            title={String(total)}
          >
            {formatTokensCompact(total)}
          </span>{" "}
          tokens
        </p>
        {days.length >= 3 ? <DailyUsageChart days={days} /> : null}
        {range ? (
          <p className="m-0 shrink-0 whitespace-nowrap text-right font-mono text-[11px] leading-5 text-text-muted @min-[680px]:min-w-32">
            {range}
          </p>
        ) : null}
      </div>
      <Reveal open={open}>
        <dl
          aria-label="Token totals"
          className="m-0 flex flex-wrap gap-x-8 gap-y-3 pt-1.5 @min-[680px]:gap-x-14"
        >
          <TokenStat label="In" value={totals.inputTokens} />
          <TokenStat label="Out" value={totals.outputTokens} />
          <TokenStat label="Cache read" value={totals.cacheReadInputTokens} />
          <TokenStat
            label="Cache written"
            value={totals.cacheCreationInputTokens}
          />
          <div className="flex flex-col gap-1">
            <dt className="flex items-center gap-1 text-[12px]/4 text-subtle">
              Cost
              {coverage && cost.totalUsd !== null ? (
                <span
                  data-testid="task-cost-partial"
                  className="inline-flex cursor-help text-subtle"
                  title={coverage}
                >
                  <TriangleAlert
                    size={11}
                    strokeWidth={2.4}
                    aria-hidden="true"
                  />
                  <span className="sr-only">{coverage}</span>
                </span>
              ) : null}
            </dt>
            <dd
              data-testid="task-cost"
              className="m-0 font-mono text-[13px]/[18px] text-text tabular-nums"
              title={
                cost.totalUsd === null
                  ? "No pricing for these models"
                  : String(cost.totalUsd)
              }
            >
              {cost.totalUsd === null ? "n/a" : formatUsd(cost.totalUsd)}
            </dd>
          </div>
        </dl>
      </Reveal>
    </TaskSection>
  );
}

function TokenStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-[12px]/4 text-subtle">{label}</dt>
      <dd
        className="m-0 font-mono text-[13px]/[18px] text-text tabular-nums"
        title={String(value)}
      >
        {formatTokensCompact(value)}
      </dd>
    </div>
  );
}

const CHART_HEIGHT = 20;

function DailyUsageChart({ days }: { days: UsageDay[] }) {
  const peak = days.reduce((max, day) => Math.max(max, day.tokens), 1);
  return (
    <ol
      role="list"
      aria-label="Daily token usage by session start date (UTC)"
      className="relative m-0 hidden w-[150px] shrink-0 list-none items-end p-0 @min-[680px]:flex"
    >
      {days.map((day, index) => {
        const previous = days[index - 1];
        const gap = previous ? (day.date - previous.date) / DAY_MS - 1 : 0;
        const tools = (Object.keys(TOOL_LABELS) as SessionTool[])
          .map((tool) => ({ tool, count: day.byTool.get(tool) ?? 0 }))
          .filter(({ count }) => count > 0);
        const breakdown = tools
          .map(
            ({ tool, count }) =>
              `${TOOL_LABELS[tool]}: ${tokenCount.format(count)}`,
          )
          .join(", ");
        const label = `${fullDate.format(day.date)} · ${tokenCount.format(day.tokens)} tokens`;
        const detail = breakdown ? `${label} · ${breakdown}` : label;
        return (
          <DailyBar
            key={day.date}
            gap={gap}
            height={Math.max(2, (day.tokens / peak) * CHART_HEIGHT)}
            detail={detail}
          />
        );
      })}
    </ol>
  );
}

function DailyBar({
  gap,
  height,
  detail,
}: {
  gap: number;
  height: number;
  detail: string;
}) {
  return (
    <>
      {gap > 0 ? (
        <li
          aria-hidden="true"
          className="h-0.5"
          style={{
            flex: gap,
            backgroundImage:
              "linear-gradient(to right, transparent min(3px, 12%), var(--color-line) min(3px, 12%) max(88%, calc(100% - 3px)), transparent max(88%, calc(100% - 3px)))",
            backgroundSize: `${100 / gap}% 100%`,
          }}
        />
      ) : null}
      <li
        tabIndex={0}
        title={detail}
        aria-label={detail}
        className="group flex h-5 min-w-0 flex-1 flex-col items-center justify-end rounded-t-[2px] focus-visible:outline focus-visible:-outline-offset-1 focus-visible:outline-subtle"
      >
        <span
          aria-hidden="true"
          className="w-[calc(100%-min(3px,24%))] rounded-[1px] bg-subtle"
          style={{ height }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-0 bottom-full z-10 mb-1 hidden whitespace-nowrap rounded bg-state px-2 py-1 text-[11px]/[14px] text-heading group-focus-visible:block"
        >
          {detail}
        </span>
      </li>
    </>
  );
}
