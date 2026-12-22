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
    summary: "Webhook retries: four slices merged, redelivery endpoint next",
    decisions: [
      "Backoff schedule is fixed (1m, 5m, 30m, 2h, 12h) with full jitter; no per-endpoint configuration in v1.",
      "Worker claims due attempts with FOR UPDATE SKIP LOCKED: no advisory locks, no queue dependency.",
      "Dead-lettered deliveries keep the full final response body for debugging, truncated at 64KB.",
    ],
    currentState: list(
      "Four of six slices are merged; the suite is green at 118 tests.",
      "Redelivery must reset attempt_count but keep the original payload hash.",
    ),
    openQuestions: [
      "Should delivery-metrics count per endpoint or per workspace first?",
    ],
    nextStep:
      "<p>Add a way to resend a failed webhook by hand, and refuse it when the endpoint is switched off.</p>",
    steps: [
      {
        slice: "redelivery-endpoint",
        sessionTitle: "Redelivery endpoint",
        doc: "webhook-retries.tasks.md",
        updates: "state.md and the plan",
        tests: 124,
        createdAt: "2026-07-08T09:10:00.000Z",
        tokens: NO_TOKENS,
        after: {
          summary:
            "Webhook retries: failed deliveries can be resent, metrics next",
          currentState: list(
            "Five of six slices are merged; the suite is green at 124 tests.",
            "A resend starts a new attempt chain and keeps the original payload hash.",
          ),
          nextStep:
            "<p>Count how many webhooks were tried, delivered and given up on, for each endpoint.</p>",
        },
      },
      {
        slice: "delivery-metrics",
        sessionTitle: "Delivery metrics",
        doc: "webhook-retries.tasks.md",
        updates: "state.md and the plan",
        tests: 129,
        createdAt: "2026-07-09T09:30:00.000Z",
        tokens: NO_TOKENS,
        after: {
          summary: "Webhook retries: every slice merged, ready to roll out",
          currentState: list(
            "All six slices are merged; the suite is green at 129 tests.",
            "Every endpoint reports attempted, succeeded and dead-lettered deliveries.",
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
    summary: "Offline sync: clocks merged, the conflict banner next",
    decisions: [
      "Per-field last-writer-wins with vector clocks over a full CRDT: automerge’s 1.9MB and storage migration were not worth it.",
      "Clock ties break by device id, so every device agrees.",
      "Same-field conflicts surface a banner (keep mine / take theirs); sync never blocks on an answer.",
    ],
    currentState: list(
      "Vector clocks are merged, trimmed to the last four devices.",
      "The conflict banner is built, but it still shows made-up conflicts.",
    ),
    openQuestions: [
      "Do records from before clocks existed need a migration, or can a missing clock read as zero?",
    ],
    nextStep:
      "<p>Show the conflict banner when two edits really clash, then delete the mock data behind it.</p>",
    steps: [
      {
        slice: "conflict-banner",
        sessionTitle: "Real conflicts in the banner",
        doc: "sync-conflicts.design.md",
        updates: "state.md",
        tests: 63,
        createdAt: "2026-07-08T11:20:00.000Z",
        tokens: NO_TOKENS,
        after: {
          summary:
            "Offline sync: real conflicts reach the banner, ready to try",
          currentState: list(
            "The banner shows when two devices edit the same field; the mock data is gone.",
            "63 tests green, with both answers covered.",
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
    summary: "Rate limiting: headers done, the Redis outage path next",
    decisions: [
      "Sliding window over two weighted fixed counters, one Lua script, no clock coupling.",
      "Requests go through when Redis is down: availability beats strictness for v1.",
    ],
    currentState: list(
      "The plugin limits each route, and the Lua script is reviewed.",
      "The headers are in. The 429 path has tests; a Redis outage does not yet.",
    ),
    openQuestions: [
      "Do internal service tokens skip the limits, or get ten times the room?",
    ],
    nextStep:
      "<p>Stop Redis and check that requests still get through, then count how often that happens.</p>",
    steps: [
      {
        slice: "redis-outage",
        sessionTitle: "Redis outage path",
        doc: "rate-limiting.prd.md",
        updates: "state.md",
        tests: 38,
        createdAt: "2026-07-08T15:45:00.000Z",
        tokens: NO_TOKENS,
        after: {
          summary: "Rate limiting: safe without Redis, ready to switch on",
          currentState: list(
            "With Redis stopped, requests go through and a counter goes up.",
            "38 tests green, the outage included.",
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
