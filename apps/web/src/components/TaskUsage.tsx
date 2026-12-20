import type { ReactNode } from "react";
import { ArrowRight, TriangleAlert } from "lucide-react";
import {
  costFromSessions,
  freshTokenTotal,
  type SessionTool,
  type TaskTimeline,
  type TaskTimelineItem,
} from "@trace/core/browser";
import { formatTokensCompact, formatUsd } from "../format.ts";
import { ToolMark, TOOL_COLORS, TOOL_LABELS } from "./ToolMark.tsx";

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
const chartColors = {
  ...TOOL_COLORS,
  claude: "var(--color-chart-claude)",
  codex: "var(--color-chart-codex)",
};

function sessionUsage(items: TaskTimeline["items"]) {
  const sessions: SessionItem["session"][] = [];
  const byDay = new Map<number, UsageDay>();
  let latest: SessionItem | undefined;
  let latestTime = -Infinity;

  for (const item of items) {
    if (item.type !== "session") continue;
    const { session } = item;
    sessions.push(session);
    const time = Date.parse(session.createdAt);
    if (!Number.isFinite(time)) continue;
    if (time >= latestTime) {
      latest = item;
      latestTime = time;
    }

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
    latest,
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

export function TaskUsage({
  timeline,
  children,
  onViewSession,
}: {
  timeline: TaskTimeline;
  now?: Date;
  children?: ReactNode;
  onViewSession?: (id: string) => void;
}) {
  const { days, latest, cost } = sessionUsage(timeline.items);
  const totals = timeline.tokenTotals;
  const total = freshTokenTotal(totals);
  const range = usageDateRange(days);
  const coverage =
    cost.unpricedSessions > 0
      ? `${cost.pricedSessions} of ${cost.pricedSessions + cost.unpricedSessions} sessions priced`
      : null;

  return (
    <section
      aria-label="Usage"
      className="flex min-w-0 flex-col gap-4 rounded-[10px] bg-panel px-[22px] py-4 @min-[1040px]:py-5"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-4 @min-[660px]:flex-row @min-[660px]:items-center @min-[660px]:gap-12 @min-[1040px]:flex-col @min-[1040px]:items-stretch @min-[1040px]:gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className="m-0 whitespace-nowrap">
            <span className="sr-only">Total </span>
            <span
              className="font-mono text-[26px]/[30px] font-medium tracking-[-0.02em] text-heading tabular-nums"
              title={String(total)}
            >
              {formatTokensCompact(total)}
            </span>{" "}
            <span className="text-[12px]/4 text-secondary">tokens</span>
          </p>
          {range ? (
            <p className="m-0 whitespace-nowrap font-mono text-[11px]/[14px] text-subtle">
              {range}
            </p>
          ) : null}
        </div>
        {days.length >= 3 ? <DailyUsageChart days={days} /> : null}
        <dl
          aria-label="Token totals"
          className="m-0 flex min-w-0 flex-1 flex-wrap justify-between gap-x-4 gap-y-2 @min-[1040px]:flex-initial @min-[1040px]:pt-0.5"
        >
          <TokenStat label="In" value={totals.inputTokens} />
          <TokenStat label="Out" value={totals.outputTokens} />
          <div className="flex flex-col gap-[3px]">
            <dt className="text-[11px]/[14px] text-subtle">
              <span aria-hidden="true">Cache r / w</span>
              <span className="sr-only">Cache reads and writes</span>
            </dt>
            <dd
              data-testid="token-summary-cache"
              className="m-0 whitespace-nowrap font-mono text-[13px]/4 text-text tabular-nums"
            >
              <span title={String(totals.cacheReadInputTokens)}>
                {formatTokensCompact(totals.cacheReadInputTokens)}
              </span>
              <span className="sr-only"> read, </span>
              <span aria-hidden="true"> / </span>
              <span title={String(totals.cacheCreationInputTokens)}>
                {formatTokensCompact(totals.cacheCreationInputTokens)}
              </span>
              <span className="sr-only"> written</span>
            </dd>
          </div>
          <div className="flex flex-col gap-[3px]">
            <dt className="flex items-center gap-1 text-[11px]/[14px] text-subtle">
              Cost
              {coverage ? (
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
              className="m-0 font-mono text-[13px]/4 text-text tabular-nums"
              title={cost.totalUsd === null ? undefined : String(cost.totalUsd)}
            >
              {cost.totalUsd === null ? "—" : formatUsd(cost.totalUsd)}
            </dd>
          </div>
        </dl>
      </div>
      {children ??
        (latest ? <LastSession item={latest} onView={onViewSession} /> : null)}
    </section>
  );
}

function TokenStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-[3px]">
      <dt className="text-[11px]/[14px] text-subtle">{label}</dt>
      <dd
        className="m-0 font-mono text-[13px]/4 text-text tabular-nums"
        title={String(value)}
      >
        {formatTokensCompact(value)}
      </dd>
    </div>
  );
}

function DailyUsageChart({ days }: { days: UsageDay[] }) {
  const peak = days.reduce((max, day) => Math.max(max, day.tokens), 1);
  return (
    <ol
      role="list"
      aria-label="Daily token usage by session start date (UTC)"
      className="relative m-0 hidden min-h-16 flex-1 list-none items-end p-0 @min-[1040px]:flex"
    >
      {days.map((day, index) => {
        const previous = days[index - 1];
        const gap = previous ? (day.date - previous.date) / DAY_MS - 1 : 0;
        const tools = (Object.keys(chartColors) as SessionTool[])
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
            day={day}
            gap={gap}
            height={Math.max(2, (day.tokens / peak) * 64)}
            tools={tools}
            detail={detail}
          />
        );
      })}
    </ol>
  );
}

function DailyBar({
  day,
  gap,
  height,
  tools,
  detail,
}: {
  day: UsageDay;
  gap: number;
  height: number;
  tools: { tool: SessionTool; count: number }[];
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
        className="group flex h-16 min-w-0 flex-1 flex-col items-center justify-end rounded-t-[2px] focus-visible:outline focus-visible:-outline-offset-1 focus-visible:outline-subtle"
      >
        <span
          aria-hidden="true"
          className="flex w-[calc(100%-min(6px,24%))] flex-col-reverse overflow-hidden rounded-t-[2px] bg-line"
          style={{ height }}
        >
          {tools.map(({ tool, count }) => (
            <span
              key={tool}
              className="block"
              style={{
                flex: count / day.tokens,
                backgroundColor: chartColors[tool],
              }}
            />
          ))}
        </span>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-full z-10 mb-1 hidden rounded bg-state px-2 py-1 text-[11px]/[14px] text-heading group-focus-visible:block"
        >
          {detail}
        </span>
      </li>
    </>
  );
}

function LastSession({
  item,
  onView,
}: {
  item: SessionItem;
  onView?: (id: string) => void;
}) {
  const { session } = item;
  const title = item.sessionName ?? session.title ?? "Untitled session";
  const body = (
    <>
      <ToolMark tool={session.tool} />
      <span className="min-w-0 flex-1 truncate" title={title}>
        {title}
      </span>
    </>
  );

  return (
    <div className="hidden flex-col gap-1 border-t border-line pt-[14px] @min-[1040px]:flex">
      <p className="m-0 text-[11px]/[14px] text-subtle">
        Last session ·{" "}
        <time dateTime={session.createdAt}>
          {shortDate.format(new Date(session.createdAt))}
        </time>
      </p>
      {onView ? (
        <button
          type="button"
          className="flex w-full cursor-pointer items-center gap-2 text-left text-[12.5px]/[17px] text-text hover:text-heading"
          onClick={() => onView(session.id)}
          aria-label={`View session ${title}`}
        >
          {body}
          <ArrowRight
            size={12}
            aria-hidden="true"
            className="shrink-0 text-subtle"
          />
        </button>
      ) : (
        <p className="m-0 flex items-center gap-2 text-[12.5px]/[17px] text-text">
          {body}
        </p>
      )}
    </div>
  );
}
