/** The tasks the recall prompt can find, with the words people use for them. */
export type RecallTask = {
  id: "checkout" | "webhooks" | "offline" | "limits";
  title: string;
  keywords: readonly string[];
  /** Missing for the checkout: its next step moves on with the demo task. */
  nextStep?: string;
};

export const RECALL_TASKS: readonly RecallTask[] = [
  {
    id: "checkout",
    title: "Rework the checkout into a multi-step wizard",
    keywords: [
      "checkout", "wizard", "cart", "stripe", "payment", "pay", "shipping",
      "confirmation", "receipt", "abandonment", "steps",
    ],
  },
  {
    id: "webhooks",
    title: "Webhook delivery retries with backoff",
    keywords: [
      "webhook", "hook", "hooks", "delivery", "deliveries", "retry", "retries",
      "retrying", "backoff", "redelivery", "redeliver", "jitter",
    ],
    nextStep:
      "<p>redelivery-endpoint slice: POST /admin/webhooks/:id/redeliver. Reset the attempt chain, guard against redelivering an endpoint that is currently disabled.</p>",
  },
  {
    id: "offline",
    title: "Offline sync conflict resolution",
    keywords: [
      "offline", "sync", "conflict", "merge", "clock", "clocks", "vector",
      "crdt", "lww", "banner", "wifi",
    ],
    nextStep:
      "<p>Finish clock compaction, then wire real conflict detection into the banner and delete the mock data path.</p>",
  },
  {
    id: "limits",
    title: "Rate limiting middleware",
    keywords: [
      "rate", "limit", "limiter", "limiting", "throttle", "throttling", "429",
      "redis", "middleware", "quota",
    ],
    nextStep:
      "<p>Test the fail-open path with a stopped Redis container, then wire the metrics counter for limiter_fail_open_total.</p>",
  },
];

/** Words that say nothing about which task it is, however close they look. */
const GENERIC = new Set(
  `a about again an and at back bug can continue do doing feature find fix for
  from get go had have i in is it job last let lets me my of on one open our
  pick please project resume some still stuff task that the then there these
  thing things this those to up was we were what where which with work working
  yesterday you`.split(/\s+/),
);

export function recallWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’']/g, "")
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !GENERIC.has(word));
}

/** Finds the task a phrase points at, or nothing when no word gives it away. */
export function matchTask(text: string): RecallTask | undefined {
  const words = new Set(recallWords(text));
  let best: RecallTask | undefined;
  let bestScore = 0;
  for (const task of RECALL_TASKS) {
    let score = 0;
    for (const word of words)
      score += Math.max(...task.keywords.map((key) => closeness(word, key)));
    if (score > bestScore) {
      best = task;
      bestScore = score;
    }
  }
  return best;
}

/** 1 for the word itself, a little less for part of it or a slip in it. */
function closeness(word: string, key: string): number {
  if (word === key || word === `${key}s`) return 1;
  const typedSoFar = word.length >= 4 && key.startsWith(word);
  const longerForm =
    key.length >= 5 && word.startsWith(key) && word.length - key.length <= 3;
  if (typedSoFar || longerForm) return 0.9;
  if (Math.min(word.length, key.length) < 5) return 0;
  return edits(word, key) <= (key.length >= 8 ? 2 : 1) ? 0.7 : 0;
}

/** Edit distance, with two swapped letters counted as one slip. */
function edits(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i && j ? 0 : i + j)),
  );
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i]![j] = Math.min(
        d[i - 1]![j]! + 1,
        d[i]![j - 1]! + 1,
        d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  return d[a.length]![b.length]!;
}
