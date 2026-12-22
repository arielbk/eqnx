import { useSyncExternalStore } from "react";
import type {
  SessionTool,
  TaskTimeline,
  TaskTimelineItem,
} from "@trace/core/browser";
import fixture from "./fixture.json";

/**
 * The one task the whole page is about. Every piece of the app on the page
 * reads it from here, so what an agent does in one section shows in the others.
 */
const base = fixture.timeline as unknown as TaskTimeline;
/** The page has the h1, so the docs' own headings sit two levels further down. */
const baseDocs = Object.fromEntries(
  Object.entries(fixture.docs as Record<string, string>).map(([path, html]) => [
    path,
    html.replace(/<h([1-4])/g, (tag, level) => `${tag} aria-level="${+level + 2}"`),
  ]),
);

type State = NonNullable<TaskTimeline["state"]>;

/** A slice of the plan an agent can pick up, and what the task says after. */
type Step = {
  /** Its checkbox in the task DAG. */
  checkbox: number;
  slice: string;
  sessionTitle: string;
  createdAt: string;
  tokens: { input: number; output: number; cacheWrite: number; cacheRead: number };
  after: Pick<State, "summary" | "currentState" | "nextStep">;
};

const list = (...items: string[]) => [
  `<ul>\n${items.map((item) => `<li>${item}</li>`).join("\n")}\n</ul>`,
];

export const STEPS: readonly Step[] = [
  {
    checkbox: 4,
    slice: "payment-step",
    sessionTitle: "Payment step confirm flow",
    createdAt: "2026-07-07T09:20:00.000Z",
    tokens: { input: 22_310, output: 18_940, cacheWrite: 148_220, cacheRead: 1_904_310 },
    after: {
      summary: "Checkout wizard: payment step landed, confirmation next",
      currentState: list(
        "payment-step is merged behind checkout_wizard_v2; the intent survives a remount.",
        "41 tests green across the wizard suite; typecheck clean.",
        "The confirmation step is the last screen before the flag can go to 10%.",
      ),
      nextStep:
        "<p>Build the confirmation-step slice: order summary, receipt email trigger, and a flag-guarded redirect once Stripe reports the payment as settled.</p>",
    },
  },
  {
    checkbox: 5,
    slice: "confirmation-step",
    sessionTitle: "Confirmation step and receipt email",
    createdAt: "2026-07-08T14:05:00.000Z",
    tokens: { input: 17_480, output: 15_260, cacheWrite: 121_040, cacheRead: 1_410_870 },
    after: {
      summary: "Checkout wizard: all four steps work, telemetry next",
      currentState: list(
        "All four steps are merged behind checkout_wizard_v2, from cart review to confirmation.",
        "47 tests green across the wizard suite; typecheck clean.",
        "Client-side confirmation is enough for v1; webhook polling is not needed.",
      ),
      nextStep:
        "<p>Build the abandonment-telemetry slice: send step-level drop-off events into the analytics pipeline before the rollout reaches 50%.</p>",
    },
  },
  {
    checkbox: 6,
    slice: "abandonment-telemetry",
    sessionTitle: "Step-level drop-off events",
    createdAt: "2026-07-09T10:40:00.000Z",
    tokens: { input: 12_940, output: 9_870, cacheWrite: 96_310, cacheRead: 984_200 },
    after: {
      summary: "Checkout wizard: every slice merged, ready to roll out",
      currentState: list(
        "Every slice in the plan is merged behind checkout_wizard_v2.",
        "52 tests green across the wizard suite; typecheck clean.",
        "Drop-off events reach the analytics pipeline from all four steps.",
      ),
      nextStep:
        "<p>Turn checkout_wizard_v2 on for 10% of traffic and watch payment-step drop-off for two days before going to 50%.</p>",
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
  timeline: TaskTimeline;
  docs: Record<string, string>;
};

function sessionItem(step: Step, tool: SessionTool): TaskTimelineItem {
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
      taskId: base.task.id,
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

function build(
  runs: readonly SessionTool[],
  archived: boolean,
  docs: Record<string, string>,
): Snapshot {
  const last = STEPS[runs.length - 1];
  const tool = runs[runs.length - 1];
  return {
    runs,
    archived,
    docs,
    timeline: {
      ...base,
      task: {
        ...base.task,
        archivedAt: archived ? "2026-07-09T12:00:00.000Z" : null,
      },
      items: [
        ...base.items,
        ...runs.map((by, i) => sessionItem(STEPS[i]!, by)),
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

const initial = build([], false, baseDocs);
let snapshot = initial;
const listeners = new Set<() => void>();

function commit(next: Snapshot) {
  snapshot = next;
  for (const listener of listeners) listener();
}

export const demoTask = {
  get: () => snapshot,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** What the next agent to pick the task up would do; undefined when done. */
  nextStep: () => STEPS[snapshot.runs.length],
  /**
   * An agent does the next step: its session, the plan and the state move on.
   * As in the app, a task that is picked up again is no longer archived.
   */
  runNext(tool: SessionTool) {
    const step = STEPS[snapshot.runs.length];
    if (!step) return;
    const docs = Object.fromEntries(
      Object.entries(snapshot.docs).map(([path, html]) => [
        path,
        isPlan(path) ? setCheckbox(html, step.checkbox, true) : html,
      ]),
    );
    commit(build([...snapshot.runs, tool], false, docs));
  },
  toggleCheckbox(path: string, index: number, checked: boolean) {
    const html = snapshot.docs[path];
    if (html === undefined) return;
    commit(
      build(snapshot.runs, snapshot.archived, {
        ...snapshot.docs,
        [path]: setCheckbox(html, index, checked),
      }),
    );
  },
  setArchived(archived: boolean) {
    commit(build(snapshot.runs, archived, snapshot.docs));
  },
  reset() {
    commit(initial);
  },
};

export function useDemoTask(): Snapshot {
  return useSyncExternalStore(
    demoTask.subscribe,
    demoTask.get,
    () => initial,
  );
}
