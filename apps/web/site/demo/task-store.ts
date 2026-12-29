import { useSyncExternalStore } from "react";
import type {
  SessionTool,
  TaskTimeline,
  TaskTimelineItem,
} from "@trace/core/browser";
import fixture from "./fixture.json";
import { OTHER_TASKS } from "./other-tasks.ts";

const checkout = fixture.timeline as unknown as TaskTimeline;
/** The page has the h1, so the docs' own headings sit two levels further down. */
const checkoutDocs = Object.fromEntries(
  Object.entries(fixture.docs as Record<string, string>).map(([path, html]) => [
    path,
    html.replace(
      /<h([1-4])/g,
      (tag, level) => `${tag} aria-level="${+level + 2}"`,
    ),
  ]),
);

type State = NonNullable<TaskTimeline["state"]>;

/** A slice of the plan an agent can pick up, and what the task says after. */
export type Step = {
  /** Its checkbox in the checkout's task DAG. */
  checkbox?: number;
  slice: string;
  /** The same in plain words, after "Building". */
  what: string;
  sessionTitle: string;
  tests: number;
  createdAt: string;
  tokens: {
    input: number;
    output: number;
    cacheWrite: number;
    cacheRead: number;
  };
  after: Pick<State, "summary" | "currentState" | "nextStep">;
};

const list = (...items: string[]) => [
  `<ul>\n${items.map((item) => `<li>${item}</li>`).join("\n")}\n</ul>`,
];

export const STEPS: readonly Step[] = [
  {
    checkbox: 4,
    slice: "payment-step",
    what: "the payment step",
    sessionTitle: "Payment step confirm flow",
    tests: 41,
    createdAt: "2026-07-07T09:20:00.000Z",
    tokens: {
      input: 22_310,
      output: 18_940,
      cacheWrite: 148_220,
      cacheRead: 1_904_310,
    },
    after: {
      summary: "Payment works. Confirmation is next.",
      currentState: list(
        "The payment step works, and a reload never charges twice.",
        "41 tests pass.",
        "The confirmation page is the last one to build.",
      ),
      nextStep:
        "<p>Build the confirmation step: show the order, email the receipt, and wait for Stripe to say it’s paid.</p>",
    },
  },
  {
    checkbox: 5,
    slice: "confirmation-step",
    what: "the confirmation step",
    sessionTitle: "Confirmation step and receipt email",
    tests: 47,
    createdAt: "2026-07-08T14:05:00.000Z",
    tokens: {
      input: 17_480,
      output: 15_260,
      cacheWrite: 121_040,
      cacheRead: 1_410_870,
    },
    after: {
      summary: "All four steps work. Tracking is next.",
      currentState: list(
        "All four steps work, from the cart to the receipt.",
        "47 tests pass.",
        "It’s still behind the feature flag, so no customer has seen it.",
      ),
      nextStep:
        "<p>Track which step people leave the checkout on, before it goes to half of all traffic.</p>",
    },
  },
  {
    checkbox: 6,
    slice: "abandonment-telemetry",
    what: "the tracking",
    sessionTitle: "Step-level drop-off events",
    tests: 52,
    createdAt: "2026-07-09T10:40:00.000Z",
    tokens: {
      input: 12_940,
      output: 9_870,
      cacheWrite: 96_310,
      cacheRead: 984_200,
    },
    after: {
      summary: "Everything is built. It’s ready to turn on.",
      currentState: list(
        "Every step in the plan is done.",
        "52 tests pass.",
        "You can see which step people leave on.",
      ),
      nextStep:
        "<p>Turn the new checkout on for 10% of traffic, and watch the payment step for two days.</p>",
    },
  },
];

const MODELS: Record<SessionTool, string | null> = {
  claude: "claude-fable-5",
  codex: "gpt-5.4-codex",
  cursor: "composer-1",
  copilot: null,
};

type Snapshot = {
  /** The agent that did each finished step, in order. */
  runs: readonly SessionTool[];
  archived: boolean;
  pinned: boolean;
  timeline: TaskTimeline;
  docs: Record<string, string>;
};

function sessionItem(
  taskId: string,
  step: Step,
  tool: SessionTool,
): TaskTimelineItem {
  const { input, output, cacheWrite, cacheRead } = step.tokens;
  const id = `demo-${step.slice}-${tool}`;
  return {
    type: "session",
    createdAt: step.createdAt,
    sessionName: step.sessionTitle,
    fromAnotherMachine: false,
    session: {
      id,
      transcriptPath: `${tool}:${id}`,
      tool,
      model: MODELS[tool],
      title: step.sessionTitle,
      taskId,
      parentSessionId: null,
      origin: "root",
      subagentType: null,
      agentId: null,
      createdAt: step.createdAt,
      updatedAt: step.createdAt,
      machineId: "demo-machine-1",
      originMachineId: "demo-machine-1",
      tokenTotals: {
        inputTokens: input,
        outputTokens: output,
        cacheCreationInputTokens: cacheWrite,
        cacheReadInputTokens: cacheRead,
        totalTokens: input + output + cacheWrite + cacheRead,
      },
      contextTokens: null,
    },
  } as TaskTimelineItem;
}

/** Flips one box in a rendered doc, as the app's server does in the file. */
export function setCheckbox(html: string, index: number, checked: boolean) {
  return html.replace(
    new RegExp(`<input (?:checked="" )?data-checkbox-index="${index}"`),
    `<input ${checked ? 'checked="" ' : ""}data-checkbox-index="${index}"`,
  );
}

const isPlan = (path: string) => path.endsWith("checkout-wizard.tasks.md");

/** One task of the demo workspace, and what agents and the visitor do to it. */
function createDemoTask(
  base: TaskTimeline,
  baseDocs: Record<string, string>,
  steps: readonly Step[],
) {
  type Changes = Pick<Snapshot, "runs" | "archived" | "pinned" | "docs">;

  function build({ runs, archived, pinned, docs }: Changes): Snapshot {
    const last = steps[runs.length - 1];
    const tool = runs[runs.length - 1];
    return {
      runs,
      archived,
      pinned,
      docs,
      timeline: {
        ...base,
        task: {
          ...base.task,
          archivedAt: archived ? "2026-07-09T12:00:00.000Z" : null,
          pinnedAt: pinned ? "2026-07-09T12:00:00.000Z" : null,
        },
        items: [
          ...base.items,
          ...runs.map((by, i) => sessionItem(base.task.id, steps[i]!, by)),
        ],
        ...(last &&
          tool && {
            lastActivityAt: last.createdAt,
            stateUpdatedAt: last.createdAt,
            stateAuthor: { tool, model: MODELS[tool] ?? undefined },
            state: { ...base.state!, ...last.after },
          }),
      } as TaskTimeline,
    };
  }

  const initial = build({
    runs: [],
    archived: false,
    pinned: false,
    docs: baseDocs,
  });
  let snapshot = initial;
  const listeners = new Set<() => void>();

  function change(changes: Partial<Changes>) {
    snapshot = build({ ...snapshot, ...changes });
    for (const listener of listeners) listener();
  }

  return {
    slug: base.task.slug,
    initial,
    get: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** What the next agent to pick the task up would do; undefined when done. */
    nextStep: () => steps[snapshot.runs.length],
    /**
     * An agent does the next step: its session, the plan and the state move on.
     * As in the app, a task that is picked up again is no longer archived.
     */
    runNext(tool: SessionTool) {
      const step = steps[snapshot.runs.length];
      if (!step) return;
      const { checkbox } = step;
      const docs =
        checkbox === undefined
          ? snapshot.docs
          : Object.fromEntries(
              Object.entries(snapshot.docs).map(([path, html]) => [
                path,
                isPlan(path) ? setCheckbox(html, checkbox, true) : html,
              ]),
            );
      change({ runs: [...snapshot.runs, tool], archived: false, docs });
    },
    toggleCheckbox(path: string, index: number, checked: boolean) {
      const html = snapshot.docs[path];
      if (html === undefined) return;
      change({
        docs: { ...snapshot.docs, [path]: setCheckbox(html, index, checked) },
      });
    },
    setArchived: (archived: boolean) => change({ archived }),
    setPinned: (pinned: boolean) => change({ pinned }),
    /** Undoes the work. Where the visitor pinned it is not part of that. */
    reset: () => change({ runs: [], archived: false, docs: baseDocs }),
  };
}

export type DemoTask = ReturnType<typeof createDemoTask>;

/**
 * The task the page is about. Every piece of the app on the page reads it from
 * here, so what an agent does in one section shows in the others.
 */
export const demoTask = createDemoTask(checkout, checkoutDocs, STEPS);

/** The whole workspace, for the sidebar and the recall prompt. */
export const demoTasks: readonly DemoTask[] = [
  demoTask,
  ...OTHER_TASKS.map(({ timeline, steps }) =>
    createDemoTask(timeline, {}, steps),
  ),
];

export const findDemoTask = (slug: string) =>
  demoTasks.find((task) => task.slug === slug);

export function useDemoTask(task: DemoTask = demoTask): Snapshot {
  return useSyncExternalStore(task.subscribe, task.get, () => task.initial);
}

const initialTimelines = demoTasks.map((task) => task.initial.timeline);
let timelines = initialTimelines;
for (const task of demoTasks)
  task.subscribe(() => {
    timelines = demoTasks.map((each) => each.get().timeline);
  });

function subscribeToAll(listener: () => void) {
  const stops = demoTasks.map((task) => task.subscribe(listener));
  return () => stops.forEach((stop) => stop());
}

export const useDemoTimelines = () =>
  useSyncExternalStore(
    subscribeToAll,
    () => timelines,
    () => initialTimelines,
  );
