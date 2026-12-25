// What must hold on every page of the board, whatever is clicked. Bombadil
// explores the board by itself and checks these after each action. Nothing here
// knows the seeded data, so the same file runs against any board.

import { always, eventually, next, now } from "@antithesishq/bombadil";
import { isAction } from "@antithesishq/bombadil/actions";
import { actions, extract, weighted } from "@antithesishq/bombadil/browser";
import { defaultActions } from "@antithesishq/bombadil/browser/defaults";

export {
  noConsoleErrors,
  noHttpErrorCodes,
  noUncaughtExceptions,
  noUnhandledPromiseRejections,
} from "@antithesishq/bombadil/browser/defaults/properties";

// ---------------------------------------------------------------------------
// Requests

/**
 * The defaults only see the page's own response, not what it fetches. Clearing
 * the list after reading it reports each failure once, on the step that caused
 * it, and keeps it from filling up.
 */
const failedRequests = extract(({ window }) => {
  const failed = window.performance
    .getEntriesByType("resource")
    .map((entry) => entry as PerformanceResourceTiming)
    .filter(
      (entry) =>
        // A hosted board reads its tasks from another origin.
        (entry.name.startsWith(window.location.origin) ||
          entry.initiatorType === "fetch") &&
        entry.responseStatus >= 400,
    )
    .map((entry) => `${entry.responseStatus} ${entry.name}`);
  window.performance.clearResourceTimings();
  return failed;
});

export const noFailedRequests = always(
  () => failedRequests.current.length === 0,
);

// ---------------------------------------------------------------------------
// Layout

/**
 * What sticks out, or nothing while something is still moving. `#root` clips
 * its overflow, so the page never scrolls sideways: it cuts content off instead,
 * and only the root's own scroll width shows it.
 */
const overflowing = extract(({ document }) => {
  const moving = document
    .getAnimations()
    .some(
      (animation) =>
        animation.playState === "running" &&
        animation.effect?.getComputedTiming().endTime !== Infinity,
    );
  const width = document.documentElement.clientWidth;
  const content = Math.max(
    document.documentElement.scrollWidth,
    document.querySelector("#root")?.scrollWidth ?? 0,
  );
  if (moving || content <= width + 1) return [];
  return [
    `content is ${content}px wide in ${width}px`,
    ...Array.from(document.querySelectorAll("#root *"))
      .filter((element) => element.getBoundingClientRect().right > width + 1)
      .slice(0, 5)
      .map((element) => `${element.tagName}.${element.getAttribute("class")}`),
  ];
});

export const noHorizontalOverflow = always(
  () => overflowing.current.length === 0,
);

const blank = extract(({ document }) => {
  const main = document.querySelector("main, [role=status], [role=alert]");
  const skeleton = document.querySelector(".t-skel-skeleton");
  return !skeleton && !main?.textContent?.trim();
});

/** A load under 150ms draws nothing on purpose, so allow it a moment. */
export const neverBlank = always(
  now(() => blank.current).implies(
    eventually(() => !blank.current).within(2, "seconds"),
  ),
);

const loading = extract(
  ({ document }) =>
    document.querySelector(
      ".t-skel-skeleton, .doc-loading, [aria-busy=true], .animate-spin",
    ) !== null ||
    Array.from(document.querySelectorAll("[role=status]")).some((element) =>
      element.textContent?.trim().startsWith("Loading"),
    ),
);

export const loadingEnds = always(
  now(() => loading.current).implies(
    eventually(() => !loading.current).within(10, "seconds"),
  ),
);

// ---------------------------------------------------------------------------
// Tasks

type Fact = { slug: string; about: "archived" | "pinned"; value: boolean };

/** Everything the page says about any task, whichever part of it says so. */
const page = extract(({ document, window }) => {
  const slugOf = (link: Element | null) =>
    decodeURIComponent(
      /^\/task\/([^/?#]+)$/.exec(link?.getAttribute("href") ?? "")?.[1] ?? "",
    );
  const facts: Fact[] = [];
  const titles: Record<string, string> = {};

  for (const row of document.querySelectorAll(".task-row")) {
    // A row being archived shows what is about to happen, not what is.
    // Phone rows have no archive button, so no phase either.
    if ((row.getAttribute("data-archive-phase") ?? "idle") !== "idle") continue;
    const link = row.querySelector("a[href^='/task/']");
    const slug = slugOf(link);
    if (!slug) continue;
    const title = (
      link?.matches("[title]") ? link : link?.querySelector("[title]")
    )?.getAttribute("title");
    if (title) titles[slug] = title;
    const archived = row.classList.contains("task-row-archived");
    facts.push({ slug, about: "archived", value: archived });
    if (
      !archived &&
      row.querySelector(
        "button[aria-label^='Pin '], button[aria-label^='Unpin ']",
      )
    ) {
      const value = row.querySelector("button[aria-label^='Unpin ']") !== null;
      facts.push({ slug, about: "pinned", value });
    }
  }

  for (const row of document.querySelectorAll(
    ".sidebar-slot:not([inert]) .sidebar-row",
  )) {
    const link = row.querySelector("a");
    const slug = slugOf(link);
    if (!slug) continue;
    titles[slug] = link?.getAttribute("title") ?? "";
    facts.push({ slug, about: "archived", value: false });
    const button = row.querySelector("button")?.getAttribute("aria-label");
    if (button)
      facts.push({ slug, about: "pinned", value: button.startsWith("Unpin ") });
  }

  const open = /^\/task\/([^/]+)$/.exec(window.location.pathname)?.[1];
  const slug = open ? decodeURIComponent(open) : null;
  // The list's heading has no title. It outlasts the URL change by a frame.
  const heading = document.querySelector("main h1[title]")?.textContent ?? null;
  const project = document.querySelector(
    // Beside the heading, or in a phone's header.
    "main h1[title] ~ div a[href*='?project='], main nav a[href*='?project=']",
  );
  if (slug && project) {
    const value = project.getAttribute("href")!.startsWith("/archived");
    facts.push({ slug, about: "archived", value });
  }
  return { slug, heading, titles, facts };
});

// Titles do not change from the board, so one seen anywhere stays true.
const seenTitles: Record<string, string> = {};

function wrongTitle(): boolean {
  const { slug, heading, titles } = page.current;
  Object.assign(seenTitles, titles);
  return Boolean(
    slug && heading && seenTitles[slug] && heading !== seenTitles[slug],
  );
}

/** The URL changes a frame before the page does. */
export const titleMatchesUrl = always(
  now(wrongTitle).implies(eventually(() => !wrongTitle()).within(1, "seconds")),
);

function contradicts(a: Fact[], b: Fact[]): boolean {
  return a.some((one) =>
    b.some(
      (other) =>
        one.slug === other.slug &&
        one.about === other.about &&
        one.value !== other.value,
    ),
  );
}

const lastClick = extract(({ lastAction }) => {
  if (!lastAction || typeof lastAction === "string" || !("Click" in lastAction))
    return "";
  const { accessibleName, textContent } = lastAction.Click.fingerprint;
  return `${accessibleName ?? ""} ${textContent ?? ""}`;
});

/** What the previous step showed. Reset by `observe`, below. */
let shownBefore: Fact[] = [];

function disagrees(): boolean {
  const facts = [...shownBefore, ...page.current.facts];
  return contradicts(facts, facts);
}

/**
 * The list, the sidebar and the task page read separate queries, so one can lag
 * another for a moment, but what one step shows and the next must come to agree.
 */
export const archiveAndPinAgree = always(() => {
  observe();
  return now(disagrees).implies(
    eventually(() => {
      observe();
      return !disagrees();
    }).within(6, "seconds"),
  );
});

// ---------------------------------------------------------------------------
// Dialogs. The board's menus are dialogs too, so this covers them.

const dialogs = extract(
  ({ document }) =>
    document.querySelectorAll(
      ":is([role=dialog], [role=alertdialog]):not(.is-closing, [data-state=closed])",
    ).length,
);
/**
 * A closing menu still takes Escape for the tenth of a second it fades, and a
 * phone's sheet for the half second it takes to slide away. Only
 * exploration is quick enough to notice, so it waits for that.
 */
const closing = extract(
  ({ document }) =>
    document.querySelector(
      ":is([role=dialog], [role=alertdialog]):is(.is-closing, [data-state=closed])",
    ) !== null,
);
const pressedEscape = extract(
  ({ lastAction }) =>
    lastAction !== null &&
    typeof lastAction !== "string" &&
    "PressKey" in lastAction &&
    lastAction.PressKey.code === 27,
);

export const escapeClosesDialogs = always(() => {
  const before = closing.current ? 0 : dialogs.current;
  return next(() =>
    now(() => before > 0 && pressedEscape.current).implies(
      eventually(() => dialogs.current < before).within(1, "seconds"),
    ),
  );
});

/** A modal blocks the page behind it, and must stop once it is gone. */
const blocked = extract(
  ({ document, window }) =>
    window.getComputedStyle(document.body).pointerEvents === "none",
);

export const pageWorksAfterDialogs = always(
  now(() => dialogs.current === 0 && blocked.current).implies(
    eventually(() => dialogs.current > 0 || !blocked.current).within(
      2,
      "seconds",
    ),
  ),
);

// ---------------------------------------------------------------------------
// Holding still. A step takes about 40ms, so exploration would click away from
// a fault long before its time limit ran out, and the property would pass. While
// something is still to settle the only action is to wait.

const HOLD_MS = 12_000; // Longer than every limit above.

/** Archiving a row can be undone for 2.2 seconds, and is only then sent. */
const CHANGE_MS = 4_000;

const clock = extract(() => Date.now());

/** When each task was last archived or pinned, so that it can change. */
const changedAt: Record<string, number> = {};

let observedAt = 0;
let facts: Fact[] = [];
let escaping = false;
let unsettledSince: number | null = null;

/** Properties and actions both call this; it counts once per step. */
function observe(): void {
  if (clock.current === observedAt) return;
  observedAt = clock.current;

  const click = lastClick.current;
  if (/archive|pin\b/i.test(click)) {
    // Rows name their task in the button. The task page's own controls do not.
    for (const [slug, title] of Object.entries(seenTitles))
      if (click.includes(title)) changedAt[slug] = clock.current;
    if (page.current.slug) changedAt[page.current.slug] = clock.current;
  }
  if (unsettledSince === null) shownBefore = facts;
  shownBefore = shownBefore.filter(
    ({ slug }) => clock.current - (changedAt[slug] ?? 0) > CHANGE_MS,
  );
  facts = page.current.facts;

  if (pressedEscape.current) escaping = true;
  if (dialogs.current === 0) escaping = false;

  const unsettled =
    blank.current ||
    loading.current ||
    escaping ||
    (dialogs.current === 0 && blocked.current) ||
    wrongTitle() ||
    disagrees();
  if (!unsettled) unsettledSince = null;
  else unsettledSince ??= clock.current;
}

/** A fault that never settles is reported by then, so move on from it. */
function holding(): boolean {
  observe();
  return unsettledSince !== null && clock.current - unsettledSince < HOLD_MS;
}

const wait = actions(() => ["Wait" as const]);

// ---------------------------------------------------------------------------
// Actions

/** Would end the session, or destroy something a test must not. */
const OFF_LIMITS =
  /sign ?in|sign ?out|log ?out|delete|revoke|disconnect|unlink|billing|upgrade|subscri/i;

const safeDefaults = defaultActions.filter((action) => {
  // The run is about one size, and the defaults would try others.
  if (isAction(action, "SetViewport")) return false;
  if (!isAction(action, "Click") && !isAction(action, "DoubleClick"))
    return true;
  const { fingerprint } = isAction(action, "Click")
    ? action.Click
    : action.DoubleClick;
  return !OFF_LIMITS.test(
    [
      fingerprint.accessibleName,
      fingerprint.textContent,
      fingerprint.href,
    ].join(" "),
  );
});

const escape = actions(() => [{ PressKey: { code: 27 } }]).when(
  () => dialogs.current > 0 && !closing.current,
);

const move = weighted([
  [10, safeDefaults],
  [4, escape],
]);

export const explore = weighted([
  [1, wait.when(holding)],
  [1, move.when(() => !holding())],
]);
