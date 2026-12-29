import { matchTask } from "./recall.ts";
import { plain } from "./summaries.ts";
import { demoTasks, findDemoTask, type DemoTask } from "./task-store.ts";

export const DEFAULT_PROMPT =
  "check my eqnx tasks and start on whatever isn’t blocked";

/** The one task that waits for an answer before an agent can go on. */
const BLOCKED = "offline-sync-conflict-resolution";

const SHORT_NAMES: Record<string, string> = {
  "rework-the-checkout-into-a-multi-step-wizard": "Checkout wizard",
  "webhook-delivery-retries-with-backoff": "Webhook retries",
  [BLOCKED]: "Offline sync",
  "rate-limiting-middleware": "Rate limiting",
};

/** A task the agent starts on, and what it says while and after it works. */
export type Job = { task: DemoTask; name: string; doing: string; done: string };

export type Reply = {
  /** What the agent did first, dimmer than what it says. */
  did?: string;
  says: readonly string[];
  jobs: readonly Job[];
  /** It asked something, and the next prompt is the answer. */
  asks?: boolean;
  startOver?: boolean;
};

const say = (...says: string[]): Reply => ({ says, jobs: [] });

function jobFor(task: DemoTask): Job | undefined {
  const step = task.nextStep();
  return (
    step && {
      task,
      name: SHORT_NAMES[task.slug]!,
      doing: `building ${step.what}`,
      done: `built ${step.what}, ${step.tests} tests pass`,
    }
  );
}

const WHOLE_LIST =
  /\b(tasks|everything|all|list|whatever|blocked|unblocked|anything)\b/;
const SETUP = /^\$?\s*(npm|npx|pnpm|eqnx)\b/;

/** What the agent in the example terminal makes of a prompt. */
export function ask(prompt: string, answering = false): Reply {
  const text = prompt.trim().toLowerCase();
  if (/^\/?(start over|reset|clear)$/.test(text))
    return { ...say("Everything is back where it was."), startOver: true };
  if (SETUP.test(text)) return say("That one goes in your own terminal.");

  const blocked = findDemoTask(BLOCKED)!;
  if (answering && /\b(zero|0|migrat\w*)\b/.test(text)) {
    const job = jobFor(blocked);
    if (job)
      return {
        did: "Wrote your decision to the task",
        says: [/migrat/.test(text) ? "A migration, then." : "Zero, then."],
        jobs: [job],
      };
  }

  if (WHOLE_LIST.test(text)) return startAll();

  const slug = matchTask(text)?.slug;
  const task = slug && findDemoTask(slug);
  if (!task)
    return say("I can’t find a task like that. Try “webhooks”, or “the 429s”.");

  const { title } = task.get().timeline.task;
  const job = jobFor(task);
  const did = `Read “${title}”`;
  if (!job)
    return {
      did,
      says: ["The plan is done. What’s left is yours:", nextOf(task)],
      jobs: [],
    };
  if (task === blocked)
    return {
      did,
      says: ["I need a decision from you first.", questionOf(task)],
      jobs: [],
      asks: true,
    };
  return { did, says: ["I know where this was. Starting on it:"], jobs: [job] };
}

function startAll(): Reply {
  const open = demoTasks.filter((task) => !task.get().archived);
  const did = `Read ${open.length} open ${open.length === 1 ? "task" : "tasks"}`;
  const waits = open.some((task) => task.slug === BLOCKED && task.nextStep());
  const jobs = open
    .filter((task) => task.slug !== BLOCKED)
    .flatMap((task) => jobFor(task) ?? []);
  const decision = "Offline sync needs a decision from you first.";
  if (jobs.length)
    return {
      did,
      says: [
        ...(waits ? [decision] : []),
        waits
          ? "Started a subagent on each of the others:"
          : "Started a subagent on each:",
      ],
      jobs,
    };
  return {
    did,
    says: waits
      ? [decision, questionOf(findDemoTask(BLOCKED)!)]
      : ["Every plan is done. Say “start over” to go again."],
    jobs: [],
    asks: waits,
  };
}

const nextOf = (task: DemoTask) => plain(task.get().timeline.state?.nextStep);

const questionOf = (task: DemoTask) =>
  task.get().timeline.state?.openQuestions[0] ?? "";
