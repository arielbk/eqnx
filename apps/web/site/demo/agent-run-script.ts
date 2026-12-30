type Scene = {
  /** The task window: where the task stands, and what is next on it. */
  stands: string;
  next: string;
  /** The end of the last session. */
  ended: string;
  /** What the agent says when it picks the task up from here. */
  answer: readonly [string, string];
};

/**
 * The hero's few words for each point in the checkout's plan, by how many of
 * its steps are done. The sections below say the same at more length.
 */
export const SCENES: readonly Scene[] = [
  {
    stands: "Cart and shipping are done.",
    next: "Build the payment step.",
    ended: "Shipping is done.",
    answer: ["Cart and shipping are done.", "Starting on payment."],
  },
  {
    stands: "Cart, shipping and payment are done.",
    next: "Build the confirmation step.",
    ended: "Payment works. I updated the task.",
    answer: ["Payment is done.", "Starting on confirmation."],
  },
  {
    stands: "All four steps are done.",
    next: "Track which step people leave on.",
    ended: "Confirmation works. I updated the task.",
    answer: ["All four steps are done.", "Starting on the tracking."],
  },
  {
    stands: "Everything is built.",
    next: "Turn it on for 10% of traffic.",
    ended: "Tracking works. I updated the task.",
    answer: ["Everything in the plan is done.", "Turning it on is up to you."],
  },
];

/** How long each moment of a run lasts, in milliseconds. */
export const HOLD = {
  copied: 600,
  prompt: 1000,
  /** The agent at work, up to the finished step. */
  working: 1500,
} as const;
