import type { TaskTimeline } from "@trace/core/browser";
import type { Step } from "./task-store.ts";

/**
 * The rest of the demo workspace, for the sidebar and the recall prompt. Told
 * as in scripts/seed-demo-sandbox.ts, with the next steps in plainer words.
 */
type Other = {
  slug: string;
  title: string;
  description: string;
  project: string;
  at: string;
  summary: string;
  decisions: string[];
  currentState: string[];
  openQuestions: string[];
  nextStep: string;
  steps: readonly Step[];
};

const list = (...items: string[]) => [
  `<ul>\n${items.map((item) => `<li>${item}</li>`).join("\n")}\n</ul>`,
];
/** Only the checkout shows its sessions, so only its steps need the numbers. */
const NO_TOKENS = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 };

const OTHERS: readonly Other[] = [
  {
    slug: "webhook-delivery-retries-with-backoff",
    title: "Webhook delivery retries with backoff",
    description:
      "Durable webhook delivery with exponential backoff, a dead-letter table, and a redelivery admin endpoint",
    project: "atlas-api",
    at: "2026-07-05T12:00:00.000Z",
    summary: "Retries work. Resending by hand is next.",
    decisions: [
      "Backoff schedule is fixed (1m, 5m, 30m, 2h, 12h) with full jitter; no per-endpoint configuration in v1.",
      "Worker claims due attempts with FOR UPDATE SKIP LOCKED: no advisory locks, no queue dependency.",
      "Dead-lettered deliveries keep the full final response body for debugging, truncated at 64KB.",
    ],
    currentState: list(
      "Four of the six parts are done. 118 tests pass.",
      "A failed webhook is tried again after 1, 5 and 30 minutes, then twice more.",
    ),
    openQuestions: [
      "Should delivery-metrics count per endpoint or per workspace first?",
    ],
    nextStep: "<p>Add a way to resend a failed webhook by hand</p>",
    steps: [
      {
        slice: "redelivery-endpoint",
        what: "resending by hand",
        sessionTitle: "Redelivery endpoint",
        tests: 124,
        createdAt: "2026-07-08T09:10:00.000Z",
        tokens: NO_TOKENS,
        after: {
          summary: "Failed webhooks can be resent. Counting them is next.",
          currentState: list(
            "Five of the six parts are done. 124 tests pass.",
            "A resent webhook is the same as the first one.",
          ),
          nextStep:
            "<p>Count how many webhooks were tried, delivered and given up on, for each endpoint.</p>",
        },
      },
      {
        slice: "delivery-metrics",
        what: "the counts",
        sessionTitle: "Delivery metrics",
        tests: 129,
        createdAt: "2026-07-09T09:30:00.000Z",
        tokens: NO_TOKENS,
        after: {
          summary: "Everything is built. It’s ready to turn on.",
          currentState: list(
            "All six parts are done. 129 tests pass.",
            "Every endpoint shows what was sent, delivered and given up on.",
          ),
          nextStep:
            "<p>Turn retries on for one customer, and watch the dead-letter table for a day.</p>",
        },
      },
    ],
  },
  {
    slug: "offline-sync-conflict-resolution",
    title: "Offline sync conflict resolution",
    description:
      "Decide and implement the conflict strategy for offline edits: per-field last-writer-wins with vector clocks, surfaced in a conflict banner",
    project: "pulse-mobile",
    at: "2026-07-03T12:00:00.000Z",
    summary: "Edits merge. The conflict banner is next.",
    decisions: [
      "Per-field last-writer-wins with vector clocks over a full CRDT: automerge’s 1.9MB and storage migration were not worth it.",
      "Clock ties break by device id, so every device agrees.",
      "Same-field conflicts surface a banner (keep mine / take theirs); sync never blocks on an answer.",
    ],
    currentState: list(
      "Edits to different fields merge by themselves.",
      "The conflict banner is built, but it still shows made-up conflicts.",
    ),
    openQuestions: [
      "Do old notes need a migration, or can a missing clock count as zero?",
    ],
    nextStep: "<p>Show the conflict banner when two edits really clash</p>",
    steps: [
      {
        slice: "conflict-banner",
        what: "the conflict banner",
        sessionTitle: "Real conflicts in the banner",
        tests: 63,
        createdAt: "2026-07-08T11:20:00.000Z",
        tokens: NO_TOKENS,
        after: {
          summary: "Real conflicts reach the banner. It’s ready to try.",
          currentState: list(
            "The banner shows when two devices edit the same field; the mock data is gone.",
            "63 tests pass.",
          ),
          nextStep:
            "<p>Edit the same note on two phones in airplane mode, and check that both get the banner.</p>",
        },
      },
    ],
  },
  {
    slug: "rate-limiting-middleware",
    title: "Rate limiting middleware",
    description:
      "Per-key sliding-window rate limits at the Fastify plugin layer, with Redis-backed counters and standard rate-limit headers",
    project: "atlas-api",
    at: "2026-06-30T12:00:00.000Z",
    summary: "The limits work. Redis going down is next.",
    decisions: [
      "Sliding window over two weighted fixed counters, one Lua script, no clock coupling.",
      "Requests go through when Redis is down: availability beats strictness for v1.",
    ],
    currentState: list(
      "Each route has its own limit.",
      "Going over the limit is tested. Redis going down isn’t yet.",
    ),
    openQuestions: [
      "Do internal service tokens skip the limits, or get ten times the room?",
    ],
    nextStep: "<p>Stop Redis and check that requests still get through</p>",
    steps: [
      {
        slice: "redis-outage",
        what: "the Redis check",
        sessionTitle: "Redis outage path",
        tests: 38,
        createdAt: "2026-07-08T15:45:00.000Z",
        tokens: NO_TOKENS,
        after: {
          summary: "It’s safe without Redis. Ready to switch on.",
          currentState: list(
            "With Redis stopped, requests go through and a counter goes up.",
            "38 tests pass.",
          ),
          nextStep:
            "<p>Log who would have been limited for a week, before turning anyone away.</p>",
        },
      },
    ],
  },
];

export const OTHER_TASKS = OTHERS.map(
  ({ slug, title, description, project, at, steps, ...state }) => ({
    steps,
    timeline: {
      task: {
        id: slug,
        slug,
        title,
        description,
        createdAt: at,
        projectRoot: `/Users/you/code/${project}`,
        projectId: project,
        projectSlug: project,
        archivedAt: null,
        pinnedAt: null,
      },
      lastActivityAt: at,
      tokenTotals: {
        inputTokens: 0,
        outputTokens: 0,
        cacheCreationInputTokens: 0,
        cacheReadInputTokens: 0,
        totalTokens: 0,
      },
      items: [],
      state,
      stateUpdatedAt: at,
      stateAuthor: { tool: "claude", model: "claude-fable-5" },
      stateStale: false,
    } as unknown as TaskTimeline,
  }),
);
