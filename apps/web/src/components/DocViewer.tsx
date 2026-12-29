import { useEffect, useLayoutEffect, useRef, type MouseEvent } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { formatBytes, truncatePath } from "../format.ts";
import {
  HttpError,
  type DocContents,
  useDocContents,
  useToggleCheckbox,
  useMoveDoc,
} from "../lib/api.ts";
import { resolveTaskDocLink } from "../lib/doc-link-resolver.ts";
import { useTraceDataSource } from "../lib/trace-data-source.ts";
import { cn } from "../lib/utils.ts";
import { Dropdown, DropdownContent, DropdownTrigger } from "./ui/Dropdown.tsx";
import { SkeletonLine } from "./SkeletonReveal.tsx";
import { useClipboardCopy } from "./useClipboardCopy.ts";

export type PromotedDoc = {
  repoPath: string;
  missing: boolean;
  otherCheckout?: string;
};

const QUIET =
  "cursor-pointer border-0 bg-transparent p-0 text-[12px] leading-4 text-text-muted hover:text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const OPEN_OVERLAY = ".sidebar-slot[data-overlay]:not([data-closing])";

const MENU_ITEM =
  "flex w-full cursor-pointer flex-col gap-0.5 rounded-sm border-0 bg-transparent px-2.5 py-2 text-left hover:bg-chip-bg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent disabled:cursor-wait disabled:opacity-50";

/** Back to the task from a doc that has taken the task's place. */
export function BackToTask({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Back to task"
      onClick={onClick}
      className={cn(QUIET, "text-[13px] leading-[18px]")}
    >
      ← Task
    </button>
  );
}

/**
 * One task doc as a reading column: a header naming the file and what can be
 * done with it, then its contents. The page decides what sits beside it.
 */
export function DocViewer({
  taskRef,
  docPath,
  knownDocPaths = [],
  split = false,
  compact = false,
  showBack = false,
  drawer = false,
  closing = false,
  takesFocus = true,
  meta,
  onClose,
  onNavigateDocRoute,
  promoted,
  canMoveToRepo = false,
  onMoved,
}: {
  taskRef: string;
  docPath: string;
  knownDocPaths?: readonly string[];
  /** Beside the task: a smaller header with Close. */
  split?: boolean;
  /** Phone width: the header's actions move into the menu. */
  compact?: boolean;
  /** Nothing beside the doc leads back to the task, so the header must. */
  showBack?: boolean;
  /** In a phone's drawer, over the task: it closes instead of going back. */
  drawer?: boolean;
  /** On its way out: still on screen, but already closed. */
  closing?: boolean;
  /** Off where the doc is part of a page rather than what was just opened. */
  takesFocus?: boolean;
  meta?: { updated?: string; sizeBytes?: number | null; newer?: boolean };
  onClose: () => void;
  onNavigateDocRoute?: (route: string) => void;
  /** Set when the doc was promoted into the project repo. */
  promoted?: PromotedDoc;
  canMoveToRepo?: boolean;
  onMoved?: (path: string) => void;
}) {
  const query = useDocContents(taskRef, docPath);
  const toggleCheckbox = useToggleCheckbox();
  const moveDoc = useMoveDoc();
  const source = useTraceDataSource();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const isStateDoc = docPath.split(/[\\/]/).pop()?.toLowerCase() === "state.md";
  const canMoveDoc =
    !isStateDoc &&
    !promoted?.missing &&
    !promoted?.otherCheckout &&
    source.capabilities.docEdits &&
    (Boolean(promoted) || canMoveToRepo);
  // A copy borrowed from another checkout may be another branch's version, so
  // it is read-only here just like a source with nowhere to write.
  const canEditDoc =
    source.capabilities.docEdits &&
    !promoted?.otherCheckout &&
    !moveDoc.isPending;
  const name = promoted?.repoPath ?? truncatePath(docPath);
  const raw =
    query.data !== undefined && !query.data.contentType.startsWith("text/html");

  useEffect(() => {
    if (!closing && takesFocus)
      titleRef.current?.focus({ preventScroll: true });
  }, [closing, takesFocus]);

  useEffect(() => {
    if (closing) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // Menus, dialogs and the floating task list take Escape first.
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest("[data-radix-popper-content-wrapper], [role=dialog]")
      )
        return;
      if (document.querySelector(OPEN_OVERLAY)) return;
      onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [closing, onClose]);

  function move() {
    moveDoc.mutate(
      { ref: taskRef, path: docPath, to: promoted ? "task" : "repo" },
      { onSuccess: (doc) => onMoved?.(doc.path) },
    );
  }

  const menu =
    compact || canMoveDoc ? (
      <DocMenu
        path={compact ? docPath : undefined}
        move={
          canMoveDoc
            ? {
                pending: moveDoc.isPending,
                label: promoted ? "Move to task storage" : "Move to repository",
                explanation: promoted
                  ? "Git will show a deletion if the file was tracked."
                  : "Moves into the repository’s docs folder and stays linked to this task.",
                run: move,
              }
            : undefined
        }
      />
    ) : null;

  const actions = (
    <div className="flex shrink-0 items-center gap-4">
      {moveDoc.isPending && (
        <span role="status" className="text-[12px] text-subtle">
          Moving…
        </span>
      )}
      {raw && <span className="text-[12px] text-subtle">Raw contents</span>}
      {!compact && <CopyPath path={docPath} />}
      {!compact && menu}
      {split && (
        <button type="button" className={QUIET} onClick={onClose}>
          Close
        </button>
      )}
    </div>
  );

  const updated = meta?.updated ? Date.parse(meta.updated) : NaN;
  const title = (
    <h2
      ref={titleRef}
      tabIndex={-1}
      title={docPath}
      className={cn(
        "m-0 min-w-0 font-mono font-medium text-heading wrap-anywhere outline-none",
        split
          ? "text-[14px] leading-5"
          : compact
            ? "text-[17px] leading-6"
            : "text-[20px] leading-7",
      )}
    >
      {name}
    </h2>
  );

  return (
    <article
      aria-label={name}
      className={cn("flex min-w-0 flex-col", compact ? "gap-6" : "gap-8")}
    >
      <header
        className={cn(
          "flex flex-col border-b border-line pb-4",
          compact ? "gap-2.5" : "gap-3",
        )}
      >
        {showBack && (
          <div className="flex min-h-8 items-center justify-between">
            <BackToTask onClick={onClose} />
            {compact && menu}
          </div>
        )}
        {split ? (
          <div className="flex items-baseline justify-between gap-4">
            {title}
            {actions}
          </div>
        ) : (
          <>
            {drawer ? (
              <div className="flex items-start justify-between gap-4">
                {title}
                <div className="-my-2.5 flex shrink-0 items-center gap-1 [&_button]:min-h-11 [&_button]:px-2">
                  {menu}
                  <button type="button" className={QUIET} onClick={onClose}>
                    Close
                  </button>
                </div>
              </div>
            ) : (
              title
            )}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] leading-4 text-subtle">
                {Number.isFinite(updated) && (
                  <span>Updated {DATE.format(updated)}</span>
                )}
                {typeof meta?.sizeBytes === "number" && (
                  <span>{formatBytes(meta.sizeBytes)}</span>
                )}
                {meta?.newer && (
                  <span className="inline-flex items-center gap-1.5 text-amber">
                    <span
                      className="size-1.5 shrink-0 rounded-full bg-amber"
                      aria-hidden="true"
                    />
                    <span className={cn(compact && "sr-only")}>
                      Newer than the state
                    </span>
                  </span>
                )}
              </div>
              {actions}
            </div>
          </>
        )}
        {promoted && !promoted.missing && (
          <p
            data-testid="doc-viewer-promoted"
            className={cn(
              "m-0 text-[12px] leading-[18px] wrap-anywhere",
              promoted.otherCheckout ? "text-amber" : "text-subtle",
            )}
          >
            {promoted.otherCheckout
              ? `Read only · showing the copy in ${promoted.otherCheckout}`
              : canEditDoc
                ? "In the repository · edits here update the file"
                : "In the repository"}
          </p>
        )}
        {moveDoc.isError && (
          <p role="alert" className="m-0 text-[13px] text-danger">
            {moveDoc.error.message}
          </p>
        )}
      </header>
      <DocViewerBody
        query={query}
        promoted={promoted}
        onClick={(event) => {
          // First, so a code block nested in a task-list line copies instead of
          // toggling the line's checkbox.
          if (copyCodeFromClick(event)) return;

          const checkbox = checkboxToggleFromClick(event);
          if (checkbox) {
            const { input, index, checked } = checkbox;
            if (!canEditDoc) {
              // A read-only source has nowhere to persist the flip, so undo
              // it rather than show a phantom edit. Assigning `checked` back
              // outlasts the click's own toggle, so no preventDefault is
              // needed — and calling it would re-toggle instead of settle.
              input.checked = !checked;
              return;
            }
            // The native click already flipped the input optimistically;
            // persist that state and revert the input if the write fails.
            toggleCheckbox.mutate(
              { ref: taskRef, path: docPath, index, checked },
              { onError: () => (input.checked = !checked) },
            );
            return;
          }

          if (!onNavigateDocRoute) return;
          const route = docLinkRouteFromClick(event, {
            taskRef,
            docPath,
            knownDocPaths,
          });
          if (!route) return;

          event.preventDefault();
          onNavigateDocRoute(route);
        }}
      />
    </article>
  );
}

const DATE = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

function CopyPath({ path }: { path: string }) {
  const { copied, copy } = useClipboardCopy();
  return (
    <button type="button" className={QUIET} onClick={() => void copy(path)}>
      <span aria-live="polite">{copied ? "Copied" : "Copy path"}</span>
    </button>
  );
}

function DocMenu({
  path,
  move,
}: {
  path?: string;
  move?: {
    pending: boolean;
    label: string;
    explanation: string;
    run: () => void;
  };
}) {
  const { copy } = useClipboardCopy();
  return (
    <Dropdown>
      <DropdownTrigger
        aria-label="Document actions"
        className={cn(QUIET, "tracking-wider")}
      >
        •••
      </DropdownTrigger>
      <DropdownContent align="end" className="w-72 p-1.5">
        {({ close }) => (
          <div className="flex flex-col">
            {path && (
              <button
                type="button"
                className={MENU_ITEM}
                onClick={() => {
                  void copy(path);
                  close();
                }}
              >
                <span className="text-[13px] leading-5 text-text">
                  Copy path
                </span>
              </button>
            )}
            {move && (
              <button
                type="button"
                aria-label={move.label}
                disabled={move.pending}
                className={MENU_ITEM}
                onClick={() => {
                  move.run();
                  close();
                }}
              >
                <span className="text-[13px] leading-5 text-text">
                  {move.label}
                </span>
                <span className="text-[12px] leading-[18px] text-subtle">
                  {move.explanation}
                </span>
              </button>
            )}
          </div>
        )}
      </DropdownContent>
    </Dropdown>
  );
}

function DocViewerBody({
  query,
  onClick,
  promoted,
}: {
  query: UseQueryResult<DocContents, Error>;
  onClick?: (event: MouseEvent<HTMLDivElement>) => void;
  promoted?: { repoPath: string; missing: boolean };
}) {
  const proseRef = useRef<HTMLDivElement>(null);
  const { remote } = useTraceDataSource();
  const html = query.data?.contentType.startsWith("text/html")
    ? query.data.body
    : null;

  // The doc arrives as server-rendered HTML, so React can't own children inside
  // it. React can replace that HTML on a parent rerender even when the string
  // is unchanged, so restore the buttons after every render. The helper skips
  // buttons already present; clicks use the container's delegated handler.
  useLayoutEffect(() => {
    if (html !== null && proseRef.current) addCopyButtons(proseRef.current);
  });

  if (query.isPending) {
    return (
      <div role="status" aria-label="Loading document" className="doc-loading">
        <SkeletonLine line="h-9 mb-3" bar="h-4" width="58%" />
        {["96%", "90%", "97%", "44%"].map((width) => (
          <SkeletonLine key={width} line="h-[25px]" width={width} />
        ))}
      </div>
    );
  }

  if (query.isError) {
    const notFound =
      query.error instanceof HttpError && query.error.status === 404;
    // The pointer synced but the repo file did not: it arrives with the
    // checkout (a pull, the right branch), not with EQNX.
    const notHereYet = notFound && Boolean(promoted);
    return (
      <div role="alert" className="doc-body flex flex-col items-start gap-2.5">
        <p className="m-0 text-[15px] leading-[25px] text-chip-text">
          {notHereYet
            ? remote
              ? "This document lives in the project repository."
              : "This file isn’t on this machine yet."
            : docErrorMessage(query.error)}
        </p>
        {notHereYet ? (
          <p className="m-0 text-[13px] leading-5 text-subtle">
            {remote
              ? "Only its location is synced. Open it on a computer with the repository."
              : "It lives in the project repository. Pull, or switch to the branch that has it."}
          </p>
        ) : (
          <button
            type="button"
            className={cn(QUIET, "text-[13px] text-text underline")}
            onClick={() => void query.refetch()}
          >
            Try again
          </button>
        )}
      </div>
    );
  }

  if (html !== null) {
    return (
      <div
        ref={proseRef}
        className="doc-body doc-viewer-prose text-[15px] leading-[25px] text-chip-text"
        onClick={onClick}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }

  return (
    <pre className="doc-body m-0 overflow-x-auto font-mono text-[13px] leading-[21px] whitespace-pre-wrap wrap-anywhere text-text">
      {query.data.body}
    </pre>
  );
}

function docLinkRouteFromClick(
  event: MouseEvent<HTMLDivElement>,
  {
    taskRef,
    docPath,
    knownDocPaths,
  }: {
    taskRef: string;
    docPath: string;
    knownDocPaths: readonly string[];
  },
): string | null {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return null;
  }

  const target = event.target;
  if (!(target instanceof Element)) return null;

  const anchor = target.closest("a[href]");
  if (!(anchor instanceof HTMLAnchorElement)) return null;

  return resolveTaskDocLink({
    href: anchor.getAttribute("href") ?? "",
    baseDocPath: docPath,
    knownDocPaths,
    taskRef,
  });
}

const COPY_LABEL = "Copy";
const COPIED_LABEL = "Copied";
const COPIED_RESET_MS = 1200;

function addCopyButtons(container: HTMLElement): void {
  for (const pre of container.querySelectorAll("pre")) {
    if (pre.querySelector(":scope > [data-copy-code]")) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.copyCode = "";
    button.className = "doc-code-copy";
    button.setAttribute("aria-label", "Copy code");
    button.textContent = COPY_LABEL;
    pre.append(button);
  }
}

function copyCodeFromClick(event: MouseEvent<HTMLDivElement>): boolean {
  const target = event.target;
  if (!(target instanceof Element)) return false;
  const button = target.closest("[data-copy-code]");
  if (!(button instanceof HTMLButtonElement)) return false;

  // Read the <code> rather than the <pre>, which also holds the button's label.
  const pre = button.closest("pre");
  const text = pre?.querySelector("code")?.textContent ?? "";
  // Clipboard may be unavailable (insecure context, denied permission); still
  // confirm, matching useClipboardCopy.
  navigator.clipboard?.writeText(text).catch(() => {});

  button.textContent = COPIED_LABEL;
  window.clearTimeout(Number(button.dataset.resetTimer));
  button.dataset.resetTimer = String(
    window.setTimeout(() => (button.textContent = COPY_LABEL), COPIED_RESET_MS),
  );
  return true;
}

function checkboxToggleFromClick(
  event: MouseEvent<HTMLDivElement>,
): { input: HTMLInputElement; index: number; checked: boolean } | null {
  const target = event.target;
  if (!(target instanceof Element)) return null;

  // Direct click on the box — the browser has already flipped it.
  if (target instanceof HTMLInputElement && target.type === "checkbox") {
    return readCheckbox(target, target.checked);
  }

  // Click elsewhere on the task-list line toggles the line's box, like a native
  // <label>. Anchors keep their own navigation behaviour.
  if (target.closest("a[href]")) return null;
  const input = target
    .closest("li")
    ?.querySelector(":scope > input[type='checkbox']");
  if (!(input instanceof HTMLInputElement)) return null;
  // No native flip happened here, so toggle the input ourselves to keep the
  // optimistic UI in sync before persisting.
  const checked = !input.checked;
  input.checked = checked;
  return readCheckbox(input, checked);
}

function readCheckbox(
  input: HTMLInputElement,
  checked: boolean,
): { input: HTMLInputElement; index: number; checked: boolean } | null {
  const raw = input.getAttribute("data-checkbox-index");
  if (raw === null) return null;
  const index = Number(raw);
  if (!Number.isInteger(index) || index < 0) return null;
  return { input, index, checked };
}

function docErrorMessage(error: Error): string {
  if (error instanceof HttpError) {
    if (error.status === 404) return "This document could not be found.";
    if (error.status === 400) {
      return "This document path is outside the task's docs directory.";
    }
  }
  return "This document couldn’t be read.";
}
