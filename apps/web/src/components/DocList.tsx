import { useState } from "react";
import type { TaskTimeline, TaskTimelineItem } from "@trace/core/browser";
import type { usePanel } from "../lib/motion.ts";
import { useTraceDataSource } from "../lib/trace-data-source.ts";
import { SIDEBAR_ID } from "../lib/use-sidebar.ts";
import { cn } from "../lib/utils.ts";
import { BackToTask } from "./DocViewer.tsx";
import {
  docListTitle,
  isDocNewer,
  isDocUnavailable,
  sortDocs,
} from "./LatestDocs.tsx";

type DocItem = Extract<TaskTimelineItem, { type: "doc" }>;

/** The newest docs, always including the one being read. */
function useListedDocs(
  timeline: TaskTimeline,
  selected: string,
  limit: number,
) {
  const [showAll, setShowAll] = useState(false);
  const docs = sortDocs(timeline);
  const listed = showAll
    ? docs
    : docs.filter((item, i) => i < limit || item.doc.path === selected);
  return {
    docs,
    listed,
    hidden: docs.length - listed.length,
    showAll: () => setShowAll(true),
  };
}

function NewerDot({ item, since }: { item: DocItem; since?: string }) {
  if (!isDocNewer(item, since)) return null;
  return (
    <span className="size-1.5 shrink-0 rounded-full bg-amber">
      <span className="sr-only">Newer than state</span>
    </span>
  );
}

/** Takes the task sidebar's place while a doc is open. */
export function DocList({
  timeline,
  selected,
  panel: { closing, entering },
  onBack,
  onOpenDoc,
}: {
  timeline: TaskTimeline;
  selected: string;
  panel: ReturnType<typeof usePanel>;
  onBack: () => void;
  onOpenDoc: (path: string) => void;
}) {
  const { remote } = useTraceDataSource();
  const { docs, listed, hidden, showAll } = useListedDocs(
    timeline,
    selected,
    6,
  );
  return (
    <nav
      id={SIDEBAR_ID}
      aria-label="Task documents"
      data-closing={closing || undefined}
      data-entering={entering || undefined}
      aria-hidden={closing || undefined}
      inert={closing}
      className={cn(
        "t-panel top-[var(--top-bar-height)] flex h-[calc(100dvh-var(--top-bar-height))] w-[280px] shrink-0 flex-col gap-0.5 self-start overflow-y-auto px-2 py-5",
        closing ? "fixed left-0" : "sticky",
      )}
    >
      <div className="flex flex-col items-start gap-1 px-3 pb-5">
        <BackToTask onClick={onBack} />
        <p className="m-0 text-[13px] leading-[18px] font-semibold text-text">
          {timeline.task.title}
        </p>
      </div>
      <p className="m-0 px-3 pb-1.5 text-[12px] leading-4 text-subtle">
        Docs · {docs.length}
      </p>
      {listed.map((item) => (
        <button
          key={item.doc.path}
          type="button"
          title={item.doc.path}
          aria-current={item.doc.path === selected ? "page" : undefined}
          onClick={() => onOpenDoc(item.doc.path)}
          className={cn(
            "flex w-full shrink-0 cursor-pointer items-center gap-2 rounded-sm border-0 bg-transparent px-3 py-2 text-left font-mono text-[12px] leading-[18px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
            item.doc.path === selected
              ? "bg-[var(--color-sidebar-row-selected)] text-heading"
              : "text-chip-text hover:bg-[var(--color-sidebar-row-hover)]",
            !remote && isDocUnavailable(item) && "line-through",
          )}
        >
          <span className="min-w-0 flex-1 truncate">{docListTitle(item)}</span>
          <NewerDot item={item} since={timeline.stateUpdatedAt} />
        </button>
      ))}
      {hidden > 0 && (
        <button
          type="button"
          onClick={showAll}
          className="cursor-pointer self-start border-0 bg-transparent px-3 py-2 text-[12px] leading-[18px] text-subtle hover:text-heading"
        >
          {hidden} more
        </button>
      )}
    </nav>
  );
}
