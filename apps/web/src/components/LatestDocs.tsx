import { Check, Copy } from "lucide-react";
import { useId, useState } from "react";
import type { TaskTimeline, TaskTimelineItem } from "@trace/core/browser";
import {
  formatBytes,
  formatRelativeTime,
  resolveDocDisplayTitle,
  truncatePath,
} from "../format.ts";
import {
  foldedListHeight,
  unfoldFade,
  useUnfold,
} from "../lib/use-unfold.ts";
import { useTraceDataSource } from "../lib/trace-data-source.ts";
import { cn } from "../lib/utils.ts";
import { TaskSection } from "./TaskSection.tsx";
import { useClipboardCopy } from "./useClipboardCopy.ts";

type DocItem = Extract<TaskTimelineItem, { type: "doc" }>;

type DocsProps = {
  timeline: TaskTimeline;
  now?: Date;
  onOpenDoc: (trigger: HTMLElement, path: string) => void;
};

const LATEST_DOC_LIMIT = 5;
const DOC_DATE = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

export function isDocUnavailable(item: DocItem): boolean {
  return item.doc.promoted?.missing === true || item.sizeBytes === null;
}

export function isDocNewer(item: DocItem, stateUpdatedAt?: string): boolean {
  return Boolean(
    stateUpdatedAt &&
    item.modifiedAt &&
    !isDocUnavailable(item) &&
    Date.parse(item.modifiedAt) > Date.parse(stateUpdatedAt),
  );
}

export function countNewerDocs(timeline: TaskTimeline): number {
  return timeline.items.filter(
    (item) => item.type === "doc" && isDocNewer(item, timeline.stateUpdatedAt),
  ).length;
}

export function docDate(item: DocItem): string {
  return item.modifiedAt ?? item.createdAt;
}

export function sortDocs(timeline: TaskTimeline): DocItem[] {
  return timeline.items
    .filter((item) => item.type === "doc")
    .sort((a, b) => Date.parse(docDate(b)) - Date.parse(docDate(a)));
}

export function LatestDocs({
  timeline,
  now,
  onOpenDoc,
  selectedPath,
}: DocsProps & {
  /** The doc open beside the list; it stays listed however old it is. */
  selectedPath?: string | null;
}) {
  const [showAll, setShowAll] = useState(false);
  const { ref, shown, closing } = useUnfold<HTMLUListElement>(
    showAll,
    foldedListHeight,
  );
  const { remote } = useTraceDataSource();
  const docs = sortDocs(timeline);
  if (docs.length === 0) return null;

  const missing = remote ? 0 : docs.filter(isDocUnavailable).length;
  const newer = countNewerDocs(timeline);
  const isExtra = (item: DocItem, i: number) =>
    i >= LATEST_DOC_LIMIT && item.doc.path !== selectedPath;
  return (
    <TaskSection
      title="Docs"
      note={
        <>
          {newer > 0 ? (
            <span
              data-testid="docs-newer-note"
              role="status"
              className="inline-flex items-center gap-1.5 text-amber"
            >
              <span
                className="size-1.5 shrink-0 rounded-full bg-amber"
                aria-hidden="true"
              />
              {newer} newer than the state
            </span>
          ) : null}
          {missing > 0 ? (
            <span className="text-danger">{missing} missing</span>
          ) : null}
        </>
      }
      action={
        docs.length > LATEST_DOC_LIMIT
          ? {
              label: showAll ? "Show fewer" : `All ${docs.length}`,
              expanded: showAll,
              onClick: () => setShowAll(!showAll),
            }
          : undefined
      }
    >
      <ul
        ref={ref}
        className="m-0 list-none divide-y divide-line p-0"
        aria-label="Documents"
      >
        {docs.map((item, i) => {
          const extra = isExtra(item, i);
          if (extra && !shown) return null;
          return (
            <TaskDocRow
              key={item.doc.path}
              item={item}
              now={now}
              newer={isDocNewer(item, timeline.stateUpdatedAt)}
              selected={item.doc.path === selectedPath}
              extra={extra}
              leaving={extra && closing}
              onOpenDoc={onOpenDoc}
            />
          );
        })}
      </ul>
    </TaskSection>
  );
}

/** A doc's name in a list: its title, or its place in the repo docs. */
export function docListTitle({ doc }: DocItem): string {
  const title = resolveDocDisplayTitle(doc);
  return title === truncatePath(doc.path) && doc.promoted
    ? doc.promoted.repoPath.replace(/^docs\//, "")
    : title;
}

function TaskDocRow({
  item,
  now,
  newer = false,
  selected = false,
  extra = false,
  leaving = false,
  onOpenDoc,
}: Pick<DocsProps, "now" | "onOpenDoc"> & {
  item: DocItem;
  newer?: boolean;
  selected?: boolean;
  /** Listed only while the whole list is shown. */
  extra?: boolean;
  leaving?: boolean;
}) {
  const statusId = useId();
  const freshnessId = useId();
  const { copied, copy } = useClipboardCopy();
  const { doc, sizeBytes } = item;
  const promoted = doc.promoted;
  const { remote } = useTraceDataSource();
  const missing = isDocUnavailable(item) && !remote;
  const otherCheckout = promoted?.otherCheckout;
  const name = truncatePath(doc.path);
  const displayTitle = docListTitle(item);
  const date = docDate(item);
  const dateMs = Date.parse(date);
  const dateLabel = Number.isFinite(dateMs) ? DOC_DATE.format(dateMs) : "";

  let status: string | undefined;
  let statusTitle: string | undefined;
  if (missing) {
    status = promoted?.missing
      ? "Not on this machine"
      : "Not found where it was registered";
    statusTitle = promoted?.missing
      ? `Unavailable at ${promoted.repoPath}`
      : doc.path;
  } else if (otherCheckout) {
    status = "Other checkout · read-only here";
    statusTitle = `Read from another checkout at ${otherCheckout}; read-only here`;
  } else if (promoted && !doc.description) {
    status = "Repository file";
    statusTitle = `Stored in the project repository at ${promoted.repoPath}`;
  }

  return (
    <li
      data-extra={extra ? "" : undefined}
      inert={leaving}
      className={cn("group relative min-w-0", extra && unfoldFade(leaving))}
    >
      <button
        type="button"
        data-doc-path={doc.path}
        aria-current={selected ? "page" : undefined}
        aria-label={`${missing ? "Locate" : "View"} ${name}`}
        aria-describedby={cn(status && statusId, newer && freshnessId) || undefined}
        onClick={(event) => onOpenDoc(event.currentTarget, doc.path)}
        className="-mx-3 flex w-[calc(100%+1.5rem)] min-w-0 cursor-pointer items-baseline gap-3 rounded-sm px-3 py-2 text-left hover:bg-state focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent @min-[680px]:gap-5"
      >
        <span className="flex min-w-0 flex-1 flex-col @min-[680px]:flex-row @min-[680px]:gap-5">
          <span
            title={doc.path}
            className={cn(
              "truncate font-mono text-[13px] leading-5 @min-[680px]:w-[clamp(250px,38%,380px)] @min-[680px]:shrink-0",
              missing
                ? "text-secondary line-through"
                : selected
                  ? "text-highlight"
                  : "text-text",
            )}
          >
            {displayTitle}
          </span>
          {status ? (
            <span
              id={statusId}
              title={statusTitle}
              className={cn(
                "min-w-0 truncate text-[13px] leading-5",
                missing ? "text-danger" : "text-subtle",
              )}
            >
              {status}
            </span>
          ) : null}
          {doc.description ? (
            <span
              title={doc.description}
              className={cn(
                "min-w-0 truncate text-[13px] leading-5 text-subtle",
                status && "sr-only",
              )}
            >
              {doc.description}
            </span>
          ) : null}
        </span>
        <span
          className={cn(
            "shrink-0 text-right font-mono text-[11px] leading-5",
            missing
              ? "text-danger"
              : "text-subtle opacity-0 transition-opacity duration-(--dur-hover) ease-out group-has-focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100",
          )}
        >
          {missing ? "Locate" : sizeBytes === null ? "" : formatBytes(sizeBytes)}
        </span>
        <span
          title={newer ? "Newer than state" : undefined}
          className={cn(
            "size-1.5 shrink-0 self-center rounded-full",
            newer && "bg-amber",
          )}
        >
          {newer ? (
            <span id={freshnessId} className="sr-only">
              Newer than state
            </span>
          ) : null}
        </span>
        <span
          title={dateLabel ? formatRelativeTime(date, now) : undefined}
          className="w-[52px] shrink-0 whitespace-nowrap text-right font-mono text-[11px] leading-5 text-text-muted transition-opacity duration-(--dur-hover) ease-out group-has-focus-visible:opacity-0 group-hover:opacity-0"
        >
          {dateLabel}
        </span>
      </button>
      {/* The fade sits on a wrapper so the button keeps its own press motion. */}
      <span className="pointer-events-none absolute top-1/2 -right-2 inline-flex -translate-y-1/2 opacity-0 transition-opacity duration-(--dur-hover) ease-out group-hover:pointer-events-auto group-hover:opacity-100 group-has-focus-visible:pointer-events-auto group-has-focus-visible:opacity-100">
        <button
          type="button"
          title={doc.path}
          aria-label={`Copy ${doc.path}`}
          onClick={() => void copy(doc.path)}
          className="t-control inline-flex size-8 cursor-pointer items-center justify-center rounded-control text-text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
        >
          <span
            className="t-icon-swap place-items-center"
            data-state={copied ? "b" : "a"}
            aria-hidden="true"
          >
            <span className="t-icon inline-flex" data-icon="a">
              <Copy size={14} />
            </span>
            <span className="t-icon inline-flex" data-icon="b">
              <Check size={14} className="text-highlight" />
            </span>
          </span>
          <span className="sr-only" aria-live="polite">
            {copied ? "Copied" : ""}
          </span>
        </button>
      </span>
    </li>
  );
}
