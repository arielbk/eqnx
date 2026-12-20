import { ArrowRight, Check, Copy, File } from "lucide-react";
import { useId } from "react";
import type { TaskTimeline, TaskTimelineItem } from "@trace/core/browser";
import {
  formatBytes,
  formatRelativeTime,
  resolveDocDisplayTitle,
  truncatePath,
} from "../format.ts";
import { cn } from "../lib/utils.ts";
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

function docDate(item: DocItem): string {
  return item.modifiedAt ?? item.createdAt;
}

function sortDocs(timeline: TaskTimeline): DocItem[] {
  return timeline.items
    .filter((item) => item.type === "doc")
    .sort((a, b) => Date.parse(docDate(b)) - Date.parse(docDate(a)));
}

export function LatestDocs({
  timeline,
  now,
  onOpenDoc,
  onViewAll,
}: DocsProps & { onViewAll?: () => void }) {
  const headingId = useId();
  const docs = sortDocs(timeline);
  if (docs.length === 0) return null;

  const missing = docs.filter(isDocUnavailable).length;
  const visibleDocs = onViewAll ? docs.slice(0, LATEST_DOC_LIMIT) : docs;
  return (
    <section
      aria-labelledby={headingId}
      className="min-w-0 rounded-[10px] bg-panel px-2.5 py-[18px]"
    >
      <header className="flex items-baseline justify-between gap-3 px-3 pb-2 text-xs leading-4">
        <h2 id={headingId} className="m-0 font-medium text-text-muted">
          {onViewAll ? "Latest docs" : "Docs"}
        </h2>
        <div className="flex items-center gap-2">
          {missing > 0 ? (
            <span className="text-danger">{missing} missing</span>
          ) : null}
          {missing > 0 && onViewAll ? (
            <span aria-hidden="true" className="text-subtle">·</span>
          ) : null}
          {onViewAll ? (
            <button
              type="button"
              onClick={onViewAll}
              className="inline-flex cursor-pointer items-center gap-1 rounded-sm text-subtle hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              All {docs.length}
              <ArrowRight size={12} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </header>
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {visibleDocs.map((item) => (
          <TaskDocRow
            key={item.doc.path}
            item={item}
            now={now}
            newer={isDocNewer(item, timeline.stateUpdatedAt)}
            onOpenDoc={onOpenDoc}
            showCopy={!onViewAll}
          />
        ))}
      </ul>
    </section>
  );
}

export function TaskDocsList({ timeline, now, onOpenDoc }: DocsProps) {
  const docs = sortDocs(timeline);
  if (docs.length === 0) {
    return <p className="my-4 text-sm text-text-muted">No documents yet.</p>;
  }

  return (
    <ul className="m-0 list-none divide-y divide-line p-0" aria-label="Documents">
      {docs.map((item) => (
        <TaskDocRow
          key={item.doc.path}
          item={item}
          now={now}
          newer={isDocNewer(item, timeline.stateUpdatedAt)}
          onOpenDoc={onOpenDoc}
        />
      ))}
    </ul>
  );
}

export function TaskDocRow({
  item,
  now,
  newer = false,
  onOpenDoc,
  showCopy = true,
}: Pick<DocsProps, "now" | "onOpenDoc"> & {
  item: DocItem;
  newer?: boolean;
  showCopy?: boolean;
}) {
  const statusId = useId();
  const freshnessId = useId();
  const { copied, copy } = useClipboardCopy();
  const { doc, sizeBytes } = item;
  const promoted = doc.promoted;
  const missing = isDocUnavailable(item);
  const otherCheckout = promoted?.otherCheckout;
  const name = truncatePath(doc.path);
  const title = resolveDocDisplayTitle(doc);
  const displayTitle =
    title === name && promoted
      ? promoted.repoPath.replace(/^docs\//, "")
      : title;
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
    <li className="group relative min-w-0">
      <button
        type="button"
        aria-label={`${missing ? "Locate" : "View"} ${name}`}
        aria-describedby={cn(status && statusId, newer && freshnessId) || undefined}
        onClick={(event) => onOpenDoc(event.currentTarget, doc.path)}
        className={cn(
          "flex min-h-[50px] w-full min-w-0 cursor-pointer items-center gap-2 rounded-sm px-3 py-2 text-left sm:gap-3",
          "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
          missing
            ? "bg-danger-soft hover:bg-danger/15"
            : "hover:bg-state",
        )}
      >
        <File
          size={14}
          strokeWidth={1.5}
          aria-hidden="true"
          className={cn("shrink-0 text-tag-doc", missing && "opacity-50")}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span
            title={doc.path}
            className={cn(
              "truncate font-mono text-[12.5px] leading-[17px]",
              missing ? "text-secondary line-through" : "text-text",
            )}
          >
            {displayTitle}
          </span>
          {status ? (
            <span
              id={statusId}
              title={statusTitle}
              className={cn(
                "truncate text-[11.5px] leading-[15px]",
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
                "line-clamp-1 text-[11.5px] leading-[15px] text-subtle",
                status && "sr-only",
              )}
            >
              {doc.description}
            </span>
          ) : null}
        </span>
        <span
          title={newer ? "Newer than state" : undefined}
          className={cn(
            "size-1.5 shrink-0 rounded-full",
            missing ? "bg-danger-indicator" : newer && "bg-amber",
          )}
        >
          {newer ? <span id={freshnessId} className="sr-only">Newer than state</span> : null}
        </span>
        <span
          className={cn(
            "w-[52px] shrink-0 text-right font-mono text-[11px] leading-[14px]",
            missing ? "text-danger" : "text-subtle",
          )}
        >
          {missing ? "Locate" : sizeBytes === null ? "" : formatBytes(sizeBytes)}
        </span>
        <span
          title={dateLabel ? formatRelativeTime(date, now) : undefined}
          className={cn(
            "w-[44px] shrink-0 whitespace-nowrap text-right font-mono text-[11px] leading-[14px] text-text-muted",
            showCopy &&
              "transition-opacity duration-150 ease-out group-hover:opacity-0 group-focus-within:opacity-0",
          )}
        >
          {dateLabel}
        </span>
      </button>
      {showCopy ? (
        <button
          type="button"
          title={doc.path}
          aria-label={`Copy ${doc.path}`}
          onClick={() => void copy(doc.path)}
          className="pointer-events-none absolute top-1/2 right-3 inline-flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-control text-text-muted opacity-0 transition-opacity duration-150 ease-out group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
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
      ) : null}
    </li>
  );
}
