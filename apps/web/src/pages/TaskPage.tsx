import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from "react";
import { Check, ChevronRight } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router";
import { Drawer } from "vaul";
import {
  costFromSessions,
  freshTokenTotal,
  resumeCommand,
  type LastWorkedOn,
  type StateAuthor,
  type TaskSummary,
  type TaskTimeline,
  type TaskTimelineItem,
  type TokenTotals,
} from "@trace/core/browser";
import { AppHeader } from "../components/AppHeader.tsx";
import { ConflictNote } from "../components/ConflictNote.tsx";
import { PhoneTask } from "../components/PhoneTask.tsx";
import {
  LatestDocs,
  countNewerDocs,
  isDocNewer,
  docDate,
} from "../components/LatestDocs.tsx";
import { TaskUsage } from "../components/TaskUsage.tsx";
import { Reveal, TaskSection } from "../components/TaskSection.tsx";
import { ToolMark, TOOL_LABELS } from "../components/ToolMark.tsx";
import { CopyPromptButton } from "../components/CopyPromptButton.tsx";
import { DocViewer } from "../components/DocViewer.tsx";
import { DocList } from "../components/DocList.tsx";
import {
  layoutHeight,
  useExit,
  usePanel,
  useSlideOnShift,
} from "../lib/motion.ts";
import {
  useDesktopRail,
  useDocLayout,
  useWideSidebar,
} from "../lib/use-desktop-rail.ts";
import { ReEnterButton } from "../components/ReEnterButton.tsx";
import { useClipboardCopy } from "../components/useClipboardCopy.ts";
import { TaskActionsMenu } from "../components/TaskActionsMenu.tsx";
import { ArchiveSuggestionCallout } from "../components/ArchiveSuggestion.tsx";
import {
  SkeletonLine,
  SkeletonReveal,
  useSkeletonReveal,
} from "../components/SkeletonReveal.tsx";
import { Fold } from "../components/ui/Fold.tsx";
import { Tooltip } from "../components/ui/Tooltip.tsx";
import { cn } from "../lib/utils.ts";
import {
  formatContextUsage,
  formatExactTime,
  formatModelName,
  formatRelativeTime,
  formatTokenBreakdown,
  formatTokensCompact,
  formatUsd,
  truncatePath,
} from "../format.ts";
import {
  HttpError,
  movedDocPath,
  useArchiveTask,
  useTaskTimeline,
  useUnarchiveTask,
  useDismissArchiveSuggestion,
  usePinTask,
  useUnpinTask,
} from "../lib/api.ts";
import { resolveTaskDocLink } from "../lib/doc-link-resolver.ts";
import { useTraceDataSource } from "../lib/trace-data-source.ts";
import { foldedListHeight, unfoldFade, useUnfold } from "../lib/use-unfold.ts";

export function TaskPage({
  known,
  docListOpen = true,
  sidebarPinned = false,
}: {
  /** What the task list already says about this task, shown while it loads. */
  known?: TaskSummary;
  docListOpen?: boolean;
  sidebarPinned?: boolean;
}) {
  const { id = "", "*": routeDocPath } = useParams();
  const navigate = useNavigate();
  const query = useTaskTimeline(id);
  const archiveMutation = useArchiveTask();
  const unarchiveMutation = useUnarchiveTask();
  const dismissSuggestionMutation = useDismissArchiveSuggestion();
  const pinMutation = usePinTask();
  const unpinMutation = useUnpinTask();
  const changes = [
    archiveMutation,
    unarchiveMutation,
    pinMutation,
    unpinMutation,
  ];
  const latestChange = changes.reduce((latest, change) =>
    change.submittedAt > latest.submittedAt ? change : latest,
  );

  const slug = query.data?.task.slug;
  const movedTo =
    query.data && routeDocPath
      ? movedDocPath(query.data, routeDocPath)
      : undefined;
  useEffect(() => {
    if (slug && movedTo) navigate(docRoute(slug, movedTo), { replace: true });
  }, [slug, movedTo, navigate]);

  if (query.error instanceof HttpError && query.error.status === 404)
    return (
      <main>
        <p>Task not found.</p>
      </main>
    );

  const data = query.data;
  if (query.isError && !data)
    return (
      <main className="mx-auto w-full max-w-[972px] px-5 md:px-14 md:pt-12">
        <AppHeader bordered={false} freshness="never" />
        <p role="alert" className="mt-6 text-text-muted text-caption">
          Couldn’t load this task.{" "}
          <button
            type="button"
            className="cursor-pointer text-highlight"
            onClick={() => void query.refetch()}
          >
            Try again
          </button>
        </p>
      </main>
    );

  return (
    // Keyed, so moving to another task starts its own wait.
    <TaskLoad
      key={id}
      ready={!query.isLoading}
      // A doc's page may not show the task at all.
      known={routeDocPath ? undefined : known}
    >
      {data ? (
        <TaskTimelineView
          key={data.task.id}
          timeline={data}
          routedDocPath={movedTo ?? routeDocPath ?? null}
          docListOpen={docListOpen}
          sidebarPinned={sidebarPinned}
          onOpenDoc={(path, options) =>
            navigate(docRoute(data.task.slug, path), options)
          }
          onNavigateDocRoute={(route) => navigate(route)}
          onCloseDoc={() =>
            navigate(`/task/${encodeURIComponent(data.task.slug)}`)
          }
          onArchive={() => archiveMutation.mutate(id)}
          onUnarchive={() => unarchiveMutation.mutate(id)}
          onTogglePin={() =>
            (data.task.pinnedAt === null ? pinMutation : unpinMutation).mutate(
              id,
            )
          }
          changeFailed={latestChange.isError}
          onDismissArchiveSuggestion={() =>
            dismissSuggestionMutation.mutate(id)
          }
        />
      ) : null}
    </TaskLoad>
  );
}

function TaskLoad({
  ready,
  known,
  children,
}: {
  ready: boolean;
  known?: TaskSummary;
  children: ReactNode;
}) {
  const immediate = Boolean(known);
  const reveal = useSkeletonReveal(ready, { immediate });
  // Fixed at mount: the bars of a wait already under way don't start over.
  const [barDelay] = useState(immediate ? "150ms" : "0ms");
  return (
    <div style={{ "--skel-delay": barDelay } as CSSProperties}>
      <SkeletonReveal
        state={reveal}
        skeleton={<TaskDetailSkeleton known={known} />}
      >
        {children}
      </SkeletonReveal>
    </div>
  );
}

/**
 * The task page in outline. The list already knows a task's name, project and
 * next step, so those show at once and only the rest is left to wait for.
 */
export function TaskDetailSkeleton({ known }: { known?: TaskSummary }) {
  const phone = !useDesktopRail();
  const next = known?.nextStep;
  return (
    <main className="task-detail-skeleton @container mx-auto w-full max-w-[972px] wrap-anywhere">
      <div className="flex flex-col gap-8 px-5 pb-18 md:gap-10 md:px-14 md:pt-12">
        <div className="-mb-4 md:hidden">
          <AppHeader
            project={known?.projectSlug}
            bordered={false}
            freshness="never"
          />
        </div>
        {phone ? (
          <div className="flex flex-col gap-8">
            <div className="flex flex-col gap-3">
              {known ? (
                // Leaves room for the task's menu, so the title wraps as it will.
                <p className="m-0 pr-[44px] text-[15px]/[22px] font-medium text-secondary">
                  {known.title}
                </p>
              ) : (
                <SkeletonLine line="h-[22px]" width="60%" />
              )}
              <div>
                <SkeletonLine line="h-[34px]" bar="h-5" width="92%" />
                <SkeletonLine line="h-[34px]" bar="h-5" width="64%" />
              </div>
              <SkeletonLine line="h-5" bar="h-2" width="44%" />
              <div>
                <SkeletonLine line="h-6" width="96%" />
                <SkeletonLine line="h-6" width="88%" />
                <SkeletonLine line="h-6" width="52%" />
              </div>
            </div>
            {next ? (
              <div className="t-skel-fade flex flex-col gap-2">
                <p className="m-0 text-[13px]/[18px] font-medium text-highlight">
                  Next
                </p>
                <p
                  className={cn(
                    "m-0 font-medium text-text",
                    next.length > 180
                      ? "text-[16px]/[25px]"
                      : "text-[19px]/7 tracking-[-0.01em]",
                  )}
                >
                  {next}
                </p>
              </div>
            ) : null}
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-6">
              <div className="flex min-w-0 flex-1 flex-col gap-2.5">
                {known ? (
                  <p className="m-0 text-page-title leading-[34px] font-bold tracking-[-0.02em] text-heading">
                    {known.title}
                  </p>
                ) : (
                  <SkeletonLine line="h-[34px]" bar="h-5" width="56%" />
                )}
                {known ? (
                  known.description && (
                    <p className="m-0 max-w-[600px] text-[14px] leading-[21px] text-text-muted">
                      {known.description}
                    </p>
                  )
                ) : (
                  <SkeletonLine line="h-[21px]" width="72%" />
                )}
                {known ? (
                  <p className="m-0 pt-1 font-mono text-[12px] leading-4 text-secondary">
                    {known.projectSlug}
                  </p>
                ) : (
                  <SkeletonLine line="h-5 pt-1" bar="h-2" width="96px" />
                )}
              </div>
              <div className="flex shrink-0 gap-2">
                <span className="t-skel-bar h-8 w-[98px]" />
                <span className="t-skel-bar h-8 w-10" />
              </div>
            </div>
            <div className="flex flex-col gap-6 @min-[820px]:flex-row @min-[820px]:gap-10">
              <div className="flex min-w-0 flex-col gap-3 @min-[820px]:max-w-[540px] @min-[820px]:flex-1">
                <SkeletonLine line="h-[25px]" bar="h-3.5" width="74%" />
                <div>
                  <SkeletonLine line="h-[21px]" width="94%" />
                  <SkeletonLine line="h-[21px]" width="86%" />
                  <SkeletonLine line="h-[21px]" width="62%" />
                </div>
                <SkeletonLine line="h-5 pt-1" bar="h-2" width="132px" />
              </div>
              {(next || !known) && (
                <div className="flex flex-col gap-2.5 border-t border-line pt-4 @min-[820px]:w-[280px] @min-[820px]:shrink-0 @min-[820px]:border-t-0 @min-[820px]:border-l @min-[820px]:pt-0 @min-[820px]:pl-6">
                  {next ? (
                    <div className="t-skel-fade flex flex-col gap-2.5">
                      <p className="m-0 text-[12px] leading-4 font-medium text-highlight">
                        Next
                      </p>
                      <p className="m-0 text-[15px] leading-[22px] font-medium text-text">
                        {next}
                      </p>
                    </div>
                  ) : (
                    <>
                      <SkeletonLine line="h-4" bar="h-2" width="32px" />
                      <div>
                        <SkeletonLine line="h-[22px]" width="96%" />
                        <SkeletonLine line="h-[22px]" width="82%" />
                        <SkeletonLine line="h-[22px]" width="48%" />
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </>
        )}
        <SkeletonSection widths={["34%", "26%", "30%"]} />
        <SkeletonSection widths={["42%", "36%"]} />
      </div>
    </main>
  );
}

function SkeletonSection({ widths }: { widths: string[] }) {
  return (
    <div>
      <SkeletonLine line="h-4 mb-1.5" bar="h-2" width="40px" />
      {widths.map((width) => (
        <div
          key={width}
          className="flex h-[38px] items-center justify-between border-t border-line"
        >
          <span className="t-skel-bar h-2.5" style={{ width }} />
          <span className="t-skel-bar h-2 w-9" />
        </div>
      ))}
    </div>
  );
}

function docRoute(taskRef: string, docPath: string): string {
  return `/task/${encodeURIComponent(taskRef)}/docs/${encodeURIComponent(docPath)}`;
}

type SessionTimelineItem = Extract<TaskTimelineItem, { type: "session" }>;

type TimelineRoot =
  | { kind: "doc"; item: Extract<TaskTimelineItem, { type: "doc" }> }
  | {
      kind: "session";
      item: SessionTimelineItem;
      children: SessionTimelineItem[];
    };

// Group every descendant session (subagents + spawned sessions, depth-first)
// under the root session that launched them, so a root's whole fan collapses
// behind one disclosure. Docs and orphaned children (parent not in view) stay
// at the top level.
export function buildTimelineTree(items: TaskTimelineItem[]): TimelineRoot[] {
  const visibleSessionIds = new Set(
    items
      .filter((item) => item.type === "session")
      .map((item) => item.session.id),
  );
  const childrenByParent = new Map<string, SessionTimelineItem[]>();

  for (const item of items) {
    if (item.type !== "session") continue;
    const parentId = item.session.parentSessionId;
    if (!parentId || !visibleSessionIds.has(parentId)) continue;

    const siblings = childrenByParent.get(parentId) ?? [];
    siblings.push(item);
    childrenByParent.set(parentId, siblings);
  }

  function descendants(sessionId: string): SessionTimelineItem[] {
    const out: SessionTimelineItem[] = [];
    for (const child of childrenByParent.get(sessionId) ?? []) {
      out.push(child);
      out.push(...descendants(child.session.id));
    }
    return out;
  }

  const roots: TimelineRoot[] = [];
  for (const item of items) {
    if (item.type === "doc") {
      roots.push({ kind: "doc", item });
      continue;
    }

    const parentId = item.session.parentSessionId;
    if (parentId && visibleSessionIds.has(parentId)) continue;

    roots.push({
      kind: "session",
      item,
      children: descendants(item.session.id),
    });
  }

  return roots;
}

// "3 subagents used 412K" — summarises a root's fan. The count reports
// subagents only (falling back to the total session count when the fan has
// none), while the token total sums fresh spend across EVERY child, subagents
// and spawned alike.
function fanOutLabel(children: SessionTimelineItem[]) {
  const subagents = children.filter(
    (c) => c.session.origin === "subagent",
  ).length;
  const count =
    subagents > 0
      ? `${subagents} subagent${subagents > 1 ? "s" : ""}`
      : `${children.length} session${children.length > 1 ? "s" : ""}`;
  const tokens = children.reduce(
    (sum, c) => sum + freshTokenTotal(c.session.tokenTotals),
    0,
  );
  return tokens > 0 ? `${count} used ${roundedTokens(tokens)}` : count;
}

function sessionOriginBadge(
  session: Extract<TaskTimelineItem, { type: "session" }>["session"],
): string | null {
  if (session.origin === "subagent") {
    return `↳ ${session.subagentType ?? "subagent"}`;
  }

  if (session.origin === "spawned") {
    return "↳ spawned session";
  }

  return null;
}

// Title for a child session that has no captured name of its own. Leading with
// the origin/type reads as a real name and avoids stacking a meaningless temp
// transcript path above the origin badge.
function sessionChildTitle(
  session: Extract<TaskTimelineItem, { type: "session" }>["session"],
): string | null {
  if (session.origin === "subagent") {
    return session.subagentType ?? "Subagent";
  }

  if (session.origin === "spawned") {
    return "Spawned session";
  }

  return null;
}

export function TaskTimelineView({
  timeline,
  now,
  archivedAt: archivedAtProp,
  routedDocPath,
  onOpenDoc,
  onNavigateDocRoute,
  onCloseDoc,
  onArchive,
  onUnarchive,
  onTogglePin,
  changeFailed = false,
  onDismissArchiveSuggestion,
  docListOpen = true,
  sidebarPinned = false,
}: {
  docListOpen?: boolean;
  /** Takes room beside the task, so toggling it moves the column. */
  sidebarPinned?: boolean;
  timeline: TaskTimeline;
  now?: Date;
  archivedAt?: string | null;
  routedDocPath?: string | null;
  onOpenDoc?: (path: string, options?: { replace: boolean }) => void;
  onNavigateDocRoute?: (route: string) => void;
  onCloseDoc?: () => void;
  onArchive?: () => void | Promise<void>;
  onUnarchive?: () => void | Promise<void>;
  onTogglePin?: () => void;
  /** The last pin or archive didn’t reach the store. */
  changeFailed?: boolean;
  onDismissArchiveSuggestion?: () => void | Promise<void>;
}) {
  const source = useTraceDataSource();
  const archivedAt =
    archivedAtProp !== undefined ? archivedAtProp : timeline.task.archivedAt;
  const isArchived = archivedAt !== null;

  const [localSelectedDocPath, setLocalSelectedDocPath] = useState<
    string | null
  >(null);
  const selectedDocPath =
    routedDocPath === undefined ? localSelectedDocPath : routedDocPath;
  const layout = useDocLayout();
  const compact = !useDesktopRail();
  const closedDocRef = useRef<string | null>(null);

  // A doc that takes the task's place starts at its top. Beside or over the task
  // it has its own pane, and the task stays where it was scrolled. Closing a doc
  // returns focus to the row it came from.
  useEffect(() => {
    if (selectedDocPath !== null) {
      closedDocRef.current = selectedDocPath;
      if (layout !== "split" && !compact)
        document.documentElement.scrollTop = 0;
      return;
    }
    // The drawer holds focus until it is gone, so it does this itself.
    if (!compact) focusClosedDocRow(closedDocRef);
  }, [selectedDocPath, layout, compact]);

  function openDoc(path: string, options?: { replace: boolean }) {
    if (onOpenDoc) {
      onOpenDoc(path, options);
      return;
    }
    setLocalSelectedDocPath(path);
  }

  function closeDoc() {
    if (onCloseDoc) {
      onCloseDoc();
      return;
    }
    setLocalSelectedDocPath(null);
  }

  // A promoted doc lists as its repo file, outside the task docs dir. Its
  // pointer (never a markdown link target) goes first so link resolution
  // still anchors relative hrefs on the task docs dir.
  const knownDocPaths = [
    ...timeline.items.flatMap((item) =>
      item.type === "doc" && item.doc.promoted
        ? [item.doc.promoted.pointerPath]
        : [],
    ),
    ...timeline.items.flatMap((item) =>
      item.type === "doc" ? [item.doc.path] : [],
    ),
  ];
  const promotedDocs = new Map(
    timeline.items.flatMap((item) =>
      item.type === "doc" && item.doc.promoted
        ? [[item.doc.path, item.doc.promoted] as const]
        : [],
    ),
  );

  function navigateStateDocLink(event: MouseEvent<HTMLElement>) {
    if (!onNavigateDocRoute) return;

    const route = docRouteFromStateClick(event, {
      taskRef: timeline.task.slug,
      knownDocPaths,
    });
    if (!route) return;

    event.preventDefault();
    onNavigateDocRoute(route);
  }

  const roots = buildTimelineTree(timeline.items.slice().reverse());
  const sessions = roots.filter((root) => root.kind === "session");
  // Subagents run inside their parent's turn, so they nest under it and never
  // count as sessions of their own.
  const sessionCount = sessions.length;
  const projectsRoute = isArchived ? "/archived" : "/tasks";
  const projectHref = `${projectsRoute}?project=${encodeURIComponent(timeline.task.projectSlug)}`;

  const docOpen = selectedDocPath !== null;
  const split = docOpen && layout === "split";
  const showList = docOpen && layout === "list" && docListOpen;
  const pane = usePanel(split, layout);
  const list = usePanel(showList, `${layout},${docOpen}`);
  // Without a split, the doc and the task take each other's place, except on a
  // phone, where the doc opens in a drawer over the task.
  const swaps = !compact && layout !== "split";
  const swap = usePanel(docOpen && swaps, layout);
  const returned = usePanel(!docOpen || !swaps, layout);
  // A closing pane still shows the doc it had.
  const [lastDocPath, setLastDocPath] = useState(selectedDocPath);
  if (docOpen && lastDocPath !== selectedDocPath)
    setLastDocPath(selectedDocPath);
  const shownDocPath =
    selectedDocPath ?? (pane.closing || compact ? lastDocPath : null);
  const beside = split || pane.closing;

  const taskColumn = useRef<HTMLDivElement>(null);
  const readingColumn = useRef<HTMLDivElement>(null);
  const docPane = useRef<HTMLDivElement>(null);
  const wide = useWideSidebar();
  useSlideOnShift(taskColumn, `${split},${sidebarPinned}`, `${layout},${wide}`);
  useSlideOnShift(readingColumn, `${showList}`, layout);
  // Each doc starts at the top of the pane.
  useLayoutEffect(() => {
    if (docPane.current) docPane.current.scrollTop = 0;
  }, [shownDocPath]);

  const item = timeline.items.find(
    (entry) => entry.type === "doc" && entry.doc.path === shownDocPath,
  );
  const viewer = shownDocPath !== null && (
    <DocViewer
      key={shownDocPath}
      taskRef={timeline.task.slug}
      docPath={shownDocPath}
      knownDocPaths={knownDocPaths}
      split={beside}
      compact={compact}
      showBack={!beside && !showList && !compact}
      drawer={compact}
      closing={pane.closing}
      meta={
        item?.type === "doc"
          ? {
              updated: docDate(item),
              sizeBytes: item.sizeBytes,
              newer: isDocNewer(item, timeline.stateUpdatedAt),
            }
          : undefined
      }
      promoted={promotedDocs.get(shownDocPath)}
      canMoveToRepo={
        Boolean(timeline.task.projectRoot) &&
        knownDocPaths.includes(shownDocPath)
      }
      // Back must not lead to where the doc no longer is.
      onMoved={(path) => openDoc(path, { replace: true })}
      onNavigateDocRoute={onNavigateDocRoute}
      onClose={closeDoc}
    />
  );

  // Wide windows keep the whole task and open the doc in a pane beside it.
  // Narrower ones have room for one of the two, so the doc takes its place. On a
  // phone it lies over the task.
  const taskPage = (!docOpen || split || compact) && (
    <div
      ref={taskColumn}
      className="@container mx-auto w-full max-w-[972px] min-w-0 self-start"
    >
      <div className="flex flex-col gap-8 px-5 pb-32 md:gap-10 md:pb-18 md:px-14 md:pt-12">
        <div className="-mb-4 md:hidden">
          <AppHeader
            project={timeline.task.projectSlug}
            projectHref={projectHref}
            bordered={false}
            freshness="failures"
          />
        </div>
        <div>
          {compact ? (
            <PhoneTask
              timeline={timeline}
              now={now}
              menu={
                source.capabilities.taskMutations && (
                  <TaskActionsMenu
                    taskRef={timeline.task.slug}
                    timeline={timeline}
                    isArchived={isArchived}
                    onArchive={onArchive}
                    onUnarchive={onUnarchive}
                    pinned={timeline.task.pinnedAt !== null}
                    onTogglePin={onTogglePin}
                    className="-my-[11px] -mr-3 size-11 shrink-0 border-transparent bg-transparent"
                  />
                )
              }
              note={<ConflictNote timeline={timeline} />}
              onDocLinkClick={navigateStateDocLink}
            />
          ) : (
            <TaskHeader
              timeline={timeline}
              now={now}
              isArchived={isArchived}
              onArchive={onArchive}
              onUnarchive={onUnarchive}
            />
          )}
          {changeFailed && (
            <p role="alert" className="m-0 mt-4 text-[13px]/5 text-danger">
              Couldn’t save that change. Try again.
            </p>
          )}
          {source.capabilities.archiveSuggestions &&
          onArchive &&
          onDismissArchiveSuggestion ? (
            <Fold
              open={Boolean(timeline.archiveSuggested) && !isArchived}
              leaveOnly
            >
              <ArchiveSuggestionCallout
                onArchive={() =>
                  void Promise.resolve(onArchive()).catch(() => {})
                }
                onDismiss={() =>
                  void Promise.resolve(onDismissArchiveSuggestion()).catch(
                    () => {},
                  )
                }
              />
            </Fold>
          ) : null}
        </div>
        {!compact && (
          <LeftOffPanel
            task={timeline.task}
            sessionCount={sessionCount}
            state={timeline.state}
            updatedAt={timeline.stateUpdatedAt}
            stateAuthor={timeline.stateAuthor}
            stale={timeline.stateStale}
            newerCount={countNewerDocs(timeline)}
            lastWorkedOn={timeline.lastWorkedOn}
            now={now}
            onDocLinkClick={navigateStateDocLink}
          />
        )}
        {!compact && <ConflictNote timeline={timeline} />}
        <LatestDocs
          timeline={timeline}
          now={now}
          selectedPath={selectedDocPath}
          onOpenDoc={(_, path) => openDoc(path)}
        />
        {sessionCount > 0 && <SessionsSection sessions={sessions} now={now} />}
        <TaskUsage timeline={timeline} />
      </div>
    </div>
  );

  return (
    <main className="flex w-full wrap-anywhere">
      {/* One wrapper in every layout, so opening a doc never remounts the task. */}
      {taskPage && (
        <div
          key="task"
          className={cn(
            "min-w-0",
            split ? "w-[47%] shrink-0" : "w-full",
            returned.entering && "t-panel-return",
          )}
        >
          {taskPage}
        </div>
      )}
      {shownDocPath !== null && list.mounted && (
        <DocList
          timeline={timeline}
          selected={shownDocPath}
          panel={list}
          onBack={closeDoc}
          onOpenDoc={(path) => openDoc(path)}
        />
      )}
      {compact && (
        <Drawer.Root
          open={docOpen}
          onOpenChange={(open) => {
            if (!open) closeDoc();
          }}
        >
          <Drawer.Portal>
            <Drawer.Overlay className="task-doc-drawer-overlay" />
            <Drawer.Content
              className="task-doc-drawer"
              aria-describedby={undefined}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                focusClosedDocRow(closedDocRef, { preventScroll: true });
              }}
            >
              <Drawer.Handle className="task-doc-drawer-handle" />
              <Drawer.Title className="sr-only">
                {shownDocPath && truncatePath(shownDocPath)}
              </Drawer.Title>
              <div ref={docPane} className="task-doc-drawer-text wrap-anywhere">
                {viewer}
              </div>
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>
      )}
      {shownDocPath !== null && !compact && (
        <div
          key="doc"
          ref={docPane}
          data-side="right"
          data-entering={pane.entering || swap.entering || undefined}
          data-closing={pane.closing || undefined}
          aria-hidden={pane.closing || undefined}
          inert={pane.closing}
          className={cn(
            "t-panel min-w-0 pb-18",
            beside
              ? // Runs up behind the top bar, so the doc scrolls under it as the
                // task does. The padding clears the bar's controls at rest.
                "top-0 h-dvh scroll-pt-[var(--top-bar-height)] self-start overflow-y-auto border-l border-line bg-bg px-14 pt-[calc(var(--top-bar-height)+48px)]"
              : "px-8 pt-12",
            // Leaving, it keeps its place without taking any, so the task can
            // already move into it.
            pane.closing ? "fixed right-0 w-[53%]" : "flex-1",
            split && "sticky -mt-[var(--top-bar-height)]",
          )}
        >
          <div ref={readingColumn} className="mx-auto max-w-[680px]">
            {viewer}
          </div>
        </div>
      )}
    </main>
  );
}

function focusClosedDocRow(
  closedDoc: { current: string | null },
  options?: FocusOptions,
) {
  const path = closedDoc.current;
  closedDoc.current = null;
  if (path === null) return;
  const rows = document.querySelectorAll<HTMLElement>("[data-doc-path]");
  Array.from(rows)
    .find((row) => row.dataset.docPath === path)
    ?.focus(options);
}

export type SessionRoot = Extract<TimelineRoot, { kind: "session" }>;

function groupTokens(root: SessionRoot) {
  return root.children.reduce(
    (total, child) => total + freshTokenTotal(child.session.tokenTotals),
    freshTokenTotal(root.item.session.tokenTotals),
  );
}

const shortDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
});

function formatTaskDate(iso: string) {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? shortDate.format(ms) : "—";
}

// "192K": whole thousands read faster in a column than one decimal place.
function roundedTokens(n: number) {
  return n >= 1000 && n < 1_000_000
    ? `${Math.round(n / 1000)}K`
    : formatTokensCompact(n);
}

const LATEST_SESSION_LIMIT = 4;

export function SessionsSection({
  sessions,
  now,
}: {
  sessions: SessionRoot[];
  now?: Date;
}) {
  const [showAll, setShowAll] = useState(false);
  const { ref, shown, closing } = useUnfold<HTMLOListElement>(
    showAll,
    foldedListHeight,
  );
  return (
    <TaskSection
      title="Sessions"
      action={
        sessions.length > LATEST_SESSION_LIMIT
          ? {
              label: showAll ? "Show fewer" : `All ${sessions.length}`,
              expanded: showAll,
              onClick: () => setShowAll(!showAll),
            }
          : undefined
      }
    >
      {/* flow-root keeps an open row's margin inside the measured height. */}
      <ol
        ref={ref}
        className="m-0 flow-root list-none divide-y divide-line p-0"
      >
        {(shown ? sessions : sessions.slice(0, LATEST_SESSION_LIMIT)).map(
          (root, i) => {
            const extra = i >= LATEST_SESSION_LIMIT;
            return (
              <SessionRow
                key={root.item.session.id}
                root={root}
                now={now}
                extra={extra}
                leaving={extra && closing}
              />
            );
          },
        )}
      </ol>
    </TaskSection>
  );
}

function sessionModel(session: SessionTimelineItem["session"]) {
  return session.model
    ? formatModelName(session.model)
    : TOOL_LABELS[session.tool];
}

// One line per session, in the task list's lanes. The row opens to what only
// matters once you've picked a session: token split, cache, cost, subagents,
// resume. Open, header and detail read as one tinted block, and everything
// that changes on the way (tint, margin, title, detail) runs on one clock.
function SessionRow({
  root,
  now,
  extra = false,
  leaving = false,
}: {
  root: SessionRoot;
  now?: Date;
  /** Listed only while the whole list is shown. */
  extra?: boolean;
  leaving?: boolean;
}) {
  const { item, children } = root;
  const { session } = item;
  const { remote } = useTraceDataSource();
  const [open, setOpen] = useState(false);
  const { ref, shown, closing } = useUnfold<HTMLDivElement>(
    open,
    sessionHeaderHeight,
  );
  const resume = useExit(!open, "--dur-hover");
  const unfoldTiming = cn(
    "ease-out",
    open ? "duration-(--dur-reveal)" : "duration-(--dur-reveal-close)",
  );
  const title =
    item.sessionName ?? sessionChildTitle(session) ?? "Untitled session";
  const originBadge = item.sessionName && sessionOriginBadge(session);
  const tokens = groupTokens(root);
  const command =
    session.origin === "root" && !item.fromAnotherMachine && !remote
      ? resumeCommand(session)
      : null;
  const costUsd = sessionCostUsd(session);
  const {
    cacheReadInputTokens: cacheRead,
    cacheCreationInputTokens: cacheWritten,
  } = session.tokenTotals;

  return (
    <li
      data-testid="timeline-session-row"
      data-extra={extra ? "" : undefined}
      inert={leaving}
      className={cn(
        "relative transition-[margin,border-color,opacity] motion-reduce:transition-opacity last:[&>[data-tint]]:bottom-0",
        unfoldTiming,
        open && "my-1 border-transparent!",
        extra && "starting:opacity-0",
        leaving && "opacity-0",
      )}
    >
      {/* Reaches past the row's edges and over the rule beneath it. */}
      <span
        data-tint
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute -inset-x-3 top-0 -bottom-px rounded-md bg-state transition-opacity",
          unfoldTiming,
          !open && "opacity-0",
        )}
      />
      <div ref={ref} className="relative">
        <div data-session-header className="group relative">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="-mx-3 flex w-[calc(100%+1.5rem)] cursor-pointer items-baseline gap-3 rounded-sm px-3 py-2 text-left hover:bg-state focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent @min-[680px]:gap-5"
          >
            <span className="flex w-[30px] shrink-0 items-center gap-1.5 self-start pt-[5px]">
              <ChevronRight
                size={10}
                strokeWidth={2.6}
                aria-hidden="true"
                className={cn(
                  "shrink-0 text-subtle transition-transform motion-reduce:transition-none",
                  unfoldTiming,
                  open && "rotate-90 text-text-muted",
                )}
              />
              <ToolMark tool={session.tool} size={13} />
            </span>
            <span
              data-session-title
              className={cn(
                "min-w-0 flex-1 text-[14px] leading-5 text-text",
                !shown && "truncate",
              )}
            >
              {title}
              {item.fromAnotherMachine && !remote && (
                <span
                  className="ml-2.5 text-[12px] text-subtle"
                  title="The transcript is on another machine"
                >
                  Other machine
                </span>
              )}
            </span>
            <span className="hidden w-[150px] shrink-0 truncate text-[13px] leading-5 text-subtle @min-[680px]:block">
              {sessionModel(session)}
            </span>
            <Tooltip label={`${tokens.toLocaleString("en-US")} tokens`}>
              <span
                data-testid="session-tokens"
                className="w-10 shrink-0 text-right font-mono text-[11px] leading-5 text-text-muted @min-[680px]:w-14"
              >
                {tokens > 0 ? roundedTokens(tokens) : "—"}
              </span>
            </Tooltip>
            <Tooltip
              label={`${formatExactTime(item.createdAt)} · ${formatRelativeTime(item.createdAt, now)}`}
            >
              <time
                data-testid="timeline-row-time"
                dateTime={item.createdAt}
                className={cn(
                  "w-[52px] shrink-0 whitespace-nowrap text-right font-mono text-[11px] leading-5 text-text-muted transition-opacity duration-(--dur-hover) ease-out",
                  command &&
                    !open &&
                    "group-has-focus-visible:opacity-0 group-hover:opacity-0 [@media(hover:none)]:opacity-100!",
                )}
              >
                {formatTaskDate(item.createdAt)}
              </time>
            </Tooltip>
          </button>
          {/* Resume takes the date's slot. Touch has no hover: open the row. */}
          {command && resume.mounted && (
            <span
              data-testid="timeline-row-resume"
              inert={open}
              className={cn(
                "pointer-events-none absolute top-[19px] right-0 -translate-y-1/2 opacity-0 transition-opacity duration-(--dur-hover) ease-out starting:opacity-0! [@media(hover:none)]:hidden",
                !open &&
                  "group-has-focus-visible:pointer-events-auto group-has-focus-visible:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100",
              )}
            >
              <CopyPromptButton
                label="Resume"
                copyLabel="Copy resume command"
                value={command}
                className="h-6 w-[52px] justify-center rounded-sm px-0! text-[11px] [&_.t-icon-swap]:hidden!"
              />
            </span>
          )}
        </div>
        {shown && (
          <div
            inert={closing}
            className={cn(
              "flex flex-col gap-3.5 pb-3.5 pl-[42px] @min-[680px]:pl-[50px]",
              unfoldFade(closing),
            )}
          >
            <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
              <dl className="m-0 flex flex-wrap gap-x-9 gap-y-3">
                {(
                  [
                    ...(originBadge ? [["Origin", originBadge] as const] : []),
                    [
                      "This session",
                      <span
                        key="split"
                        title={formatTokenBreakdown(session.tokenTotals)}
                      >
                        {sessionTokenLine(session)}
                      </span>,
                    ],
                    ...(children.length > 0
                      ? [["Subagents", fanOutLabel(children)] as const]
                      : []),
                    ...(cacheRead > 0
                      ? [
                          [
                            "Cache read",
                            formatTokensCompact(cacheRead),
                          ] as const,
                        ]
                      : []),
                    ...(cacheWritten > 0
                      ? [
                          [
                            "Cache written",
                            formatTokensCompact(cacheWritten),
                          ] as const,
                        ]
                      : []),
                    ...(costUsd !== null
                      ? [
                          [
                            "Cost",
                            <span key="cost" data-testid="session-cost">
                              {formatUsd(costUsd)}
                            </span>,
                          ] as const,
                        ]
                      : hasCapturedTokens(session.tokenTotals)
                        ? [["Cost", "No pricing"] as const]
                        : []),
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className="flex flex-col gap-1">
                    <dt className="text-[12px]/4 text-subtle">{label}</dt>
                    <dd className="m-0 font-mono text-[13px]/[18px] text-text tabular-nums">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
              {command && (
                <CopyPromptButton
                  label="Copy resume command"
                  copyLabel="Copy resume command"
                  value={command}
                  className="h-7 rounded-sm border-border-strong! bg-transparent px-3 text-[12px] font-medium leading-4 text-highlight [&_.t-icon-swap]:hidden!"
                />
              )}
            </div>
            {children.length > 0 && (
              <ul className="m-0 list-none border-l border-border-strong pl-4!">
                {children.map((child) => (
                  <ChildSessionRow key={child.session.id} item={child} />
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

// A closed row is its header with the title back on one line.
function sessionHeaderHeight(row: HTMLElement): number {
  const header = row.querySelector<HTMLElement>("[data-session-header]")!;
  const title = row.querySelector<HTMLElement>("[data-session-title]")!;
  title.style.whiteSpace = "nowrap";
  const height = layoutHeight(header);
  title.style.whiteSpace = "";
  return height;
}

// A child sits in the parent's lanes but has no date lane of its own: it ran
// inside the parent, so the date would only repeat the row above.
function ChildSessionRow({ item }: { item: SessionTimelineItem }) {
  const { session } = item;
  const title = item.sessionName ?? sessionChildTitle(session);
  // A nameless child's title already comes from its type, so it needs no tag.
  const kind = item.sessionName
    ? session.origin === "spawned"
      ? "spawned"
      : (session.subagentType ?? "subagent")
    : null;
  const tokens = freshTokenTotal(session.tokenTotals);
  return (
    <li
      className="flex items-baseline gap-3 py-1.5 text-[13px] leading-5 @min-[680px]:gap-5"
      title={formatTokenBreakdown(session.tokenTotals)}
    >
      {/* A subagent's name is often its whole prompt: one line. */}
      <span className="flex min-w-0 flex-1 gap-1 text-secondary">
        <span className="truncate" title={item.sessionName ?? undefined}>
          {title ?? "Untitled session"}
        </span>
        {kind && <span className="shrink-0 text-subtle">· {kind}</span>}
      </span>
      <span className="hidden w-[150px] shrink-0 truncate text-subtle @min-[680px]:block">
        {sessionModel(session)}
      </span>
      <span className="w-10 shrink-0 text-right font-mono text-[11px] text-subtle @min-[680px]:w-14">
        {tokens > 0 ? roundedTokens(tokens) : "—"}
      </span>
      <span aria-hidden="true" className="w-[52px] shrink-0" />
    </li>
  );
}

/** What the task is, and the two things to do with it. */
export function TaskHeader({
  titleAs: Title = "h1",
  timeline,
  now,
  isArchived,
  onArchive,
  onUnarchive,
}: {
  /** Another level where the task is not what the page is about. */
  titleAs?: "h1" | "h2";
  timeline: TaskTimeline;
  now?: Date;
  isArchived: boolean;
  onArchive?: () => void | Promise<void>;
  onUnarchive?: () => void | Promise<void>;
}) {
  const source = useTraceDataSource();
  const projectHref = `${isArchived ? "/archived" : "/tasks"}?project=${encodeURIComponent(timeline.task.projectSlug)}`;
  return (
    <div className="flex flex-col items-start justify-between gap-5 @min-[580px]:flex-row @min-[580px]:gap-6">
      <div className="flex min-w-0 flex-col gap-2.5">
        <Title
          title={`Last active ${formatRelativeTime(timeline.lastActivityAt, now)}`}
          className="m-0 text-[24px] leading-[30px] font-bold tracking-[-0.02em] text-heading md:text-page-title md:leading-[34px]"
        >
          {timeline.task.title}
        </Title>
        {timeline.task.description ? (
          <p
            data-testid="task-description"
            className="m-0 max-w-[600px] text-[14px] leading-[21px] text-text-muted"
          >
            {timeline.task.description}
          </p>
        ) : null}
        {timeline.task.projectSlug ? (
          <div className="flex flex-wrap items-center gap-x-[18px] gap-y-2 pt-1 font-mono text-[12px] leading-4 text-secondary">
            <Link
              to={projectHref}
              className="inline-flex min-w-0 items-center gap-1.5 no-underline hover:text-highlight"
            >
              {timeline.task.projectSlug}
            </Link>
          </div>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <ReEnterButton
          title={timeline.task.title}
          slug={timeline.task.slug}
          className="h-8 rounded-sm border-accent! px-3 text-[13px] leading-4 text-highlight [&_.t-icon-swap]:hidden"
        />
        {/* The menu ends in an empty status element; keep it out of the gap. */}
        {source.capabilities.taskMutations && (
          <div className="flex">
            <TaskActionsMenu
              taskRef={timeline.task.slug}
              timeline={timeline}
              isArchived={isArchived}
              onArchive={onArchive}
              onUnarchive={onUnarchive}
              className="w-10 rounded-sm bg-transparent"
            />
          </div>
        )}
      </div>
    </div>
  );
}

export function LeftOffPanel({
  task,
  sessionCount = 0,
  state,
  updatedAt,
  stateAuthor,
  stale,
  newerCount = 0,
  lastWorkedOn,
  now,
  onDocLinkClick,
}: {
  task?: TaskTimeline["task"];
  sessionCount?: number;
  state?: TaskTimeline["state"];
  updatedAt?: string;
  stateAuthor?: StateAuthor;
  stale?: boolean;
  newerCount?: number;
  lastWorkedOn?: LastWorkedOn;
  now?: Date;
  onDocLinkClick?: (event: MouseEvent<HTMLElement>) => void;
}) {
  if (!state)
    return (
      <NoStateStrip
        task={task}
        sessionCount={sessionCount}
        lastWorkedOn={lastWorkedOn}
      />
    );
  // Newer docs are counted beside the Docs heading; this covers the rest.
  const changedSince = Boolean(stale) && newerCount === 0;
  const hasSource = Boolean(
    updatedAt || stateAuthor || lastWorkedOn || changedSince,
  );
  const { openQuestions } = state;
  const { changedBy } = state;
  const author = stateAuthor
    ? TOOL_LABELS[stateAuthor.tool]
    : changedBy?.kind === "chat"
      ? changedBy.label
      : undefined;
  const model = stateAuthor?.model && formatModelName(stateAuthor.model);
  const authorLabel = `Last written by ${author}${model ? ` · ${model}` : ""}`;
  return (
    <section
      data-testid="state-card"
      aria-label="Current state"
      onClick={onDocLinkClick}
      className="flex flex-col gap-6 @min-[820px]:flex-row @min-[820px]:gap-10"
    >
      <div className="flex min-w-0 flex-col gap-3 text-[13px] leading-[21px] text-secondary @min-[820px]:flex-1 @min-[820px]:max-w-[540px]">
        {state.summary && (
          <h2
            className="state-inline m-0 text-[17px] font-semibold leading-[25px] text-heading"
            dangerouslySetInnerHTML={{ __html: state.summary }}
          />
        )}
        {state.currentState.length > 0 && (
          <div
            className="left-off-prose"
            dangerouslySetInnerHTML={{
              __html: state.currentState.join("\n"),
            }}
          />
        )}
        {state.decisions.length > 0 && <Decisions entries={state.decisions} />}
        {hasSource && (
          <div
            data-testid="state-context"
            className="flex flex-wrap items-baseline gap-x-4 gap-y-1.5 pt-1 text-[12px] leading-4 text-subtle"
          >
            {(updatedAt || author) && (
              <span>
                Written
                {updatedAt && (
                  <>
                    {" "}
                    <Tooltip
                      label={`${formatExactTime(updatedAt)} · ${formatRelativeTime(updatedAt, now)}`}
                    >
                      <time dateTime={updatedAt} data-testid="state-recency">
                        {formatTaskDate(updatedAt)}
                      </time>
                    </Tooltip>
                  </>
                )}
                {author && (
                  <>
                    {" by "}
                    <Tooltip label={authorLabel}>
                      <span
                        data-testid="state-author"
                        aria-label={authorLabel}
                      >
                        {model || author}
                      </span>
                    </Tooltip>
                  </>
                )}
              </span>
            )}
            {lastWorkedOn && (
              <LastWorkedOnContext lastWorkedOn={lastWorkedOn} />
            )}
            {changedSince && (
              <span
                data-testid="state-stale-badge"
                role="status"
                className="inline-flex items-center gap-1.5 text-amber"
              >
                <span
                  className="size-1.5 shrink-0 rounded-full bg-amber"
                  aria-hidden="true"
                />
                Docs changed since snapshot
              </span>
            )}
          </div>
        )}
      </div>
      {(state.nextStep || openQuestions.length > 0) && (
        <div className="flex flex-col gap-6 border-t border-line pt-4 @min-[820px]:w-[280px] @min-[820px]:shrink-0 @min-[820px]:border-t-0 @min-[820px]:border-l @min-[820px]:pt-0 @min-[820px]:pl-6">
          {state.nextStep && (
            <div className="flex flex-col gap-2.5">
              <h3 className="m-0 text-[12px] font-medium leading-4 text-highlight">
                Next
              </h3>
              <div
                data-testid="state-next-step"
                className="left-off-prose min-w-0 text-[15px] font-medium leading-[22px]"
                dangerouslySetInnerHTML={{ __html: state.nextStep }}
              />
            </div>
          )}
          {openQuestions.length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 className="m-0 text-[12px] font-medium leading-4 text-subtle">
                Open questions
              </h3>
              <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[13px] leading-5 text-secondary">
                {openQuestions.map((entry, i) => (
                  <li
                    key={i}
                    className="state-inline wrap-anywhere"
                    dangerouslySetInnerHTML={{ __html: entry }}
                  />
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** Settled already, so they wait behind one line until someone asks why. */
function Decisions({ entries }: { entries: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <h3 className="m-0">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="group inline-flex cursor-pointer items-center gap-2 rounded-sm font-semibold text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight"
        >
          Decisions made
          <span className="font-normal text-subtle">{entries.length}</span>
          <ChevronRight
            size={12}
            aria-hidden="true"
            className={cn(
              "text-subtle transition-transform duration-(--dur-reveal) ease-out group-hover:text-text motion-reduce:transition-none",
              open && "rotate-90",
            )}
          />
        </button>
      </h3>
      <Reveal open={open}>
        <ul className="m-0 list-disc space-y-1 pt-1 pl-4 marker:text-subtle">
          {entries.map((entry, i) => (
            <li
              key={i}
              className="state-inline"
              dangerouslySetInnerHTML={{ __html: entry }}
            />
          ))}
        </ul>
      </Reveal>
    </div>
  );
}

// Without a state there is nothing to summarise, so the card shrinks to one
// line: why it's empty, and the prompt that fills it.
function NoStateStrip({
  task,
  sessionCount,
  lastWorkedOn,
}: {
  task?: TaskTimeline["task"];
  sessionCount: number;
  lastWorkedOn?: LastWorkedOn;
}) {
  const reason =
    sessionCount === 0
      ? "No session has wrapped up yet"
      : sessionCount === 1
        ? "One session ran without wrapping up"
        : `${sessionCount} sessions ran without wrapping up`;
  return (
    <section
      data-testid="state-card"
      aria-label="Current state"
      className="flex flex-col items-start gap-3 rounded-[10px] border border-dashed border-border-strong px-[18px] py-3.5 @min-[580px]:flex-row @min-[580px]:items-center @min-[580px]:gap-3.5"
    >
      <span
        aria-hidden="true"
        className="hidden size-1.5 shrink-0 rounded-full bg-subtle @min-[580px]:block"
      />
      <p className="m-0 min-w-0 flex-1 text-[13px] leading-5 text-secondary">
        <span className="font-medium text-text">No state yet.</span> {reason},
        so there’s no summary or Next step to show.
      </p>
      {lastWorkedOn && (
        <span className="text-[12px] leading-4 text-subtle">
          <LastWorkedOnContext lastWorkedOn={lastWorkedOn} />
        </span>
      )}
      {task && (
        <CopyPromptButton
          label="Copy state prompt"
          copyLabel="Copy state prompt"
          value={`Write the state for the eqnx task "${task.title}" (${task.slug}) using the task's sessions and docs. Include the current state and next step.`}
          className="shrink-0 rounded-sm border-border-strong! bg-transparent px-3 py-[7px] text-[12px] font-medium leading-4 text-text hover:text-highlight [&_.t-icon-swap]:hidden"
        />
      )}
    </section>
  );
}

function LastWorkedOnContext({
  lastWorkedOn: { branch, worktree },
}: {
  lastWorkedOn: LastWorkedOn;
}) {
  const { copied, copy } = useClipboardCopy();
  if (!branch)
    return (
      <span
        data-testid="last-work-context"
        className="font-mono"
        title={`Last worked on ${worktree}`}
      >
        {worktree}
      </span>
    );
  return (
    <button
      type="button"
      data-testid="last-work-context"
      className="relative cursor-pointer text-left font-mono hover:text-highlight"
      aria-label={copied ? `Copied branch ${branch}` : `Copy branch ${branch}`}
      title={`Last worked on ${branch} · click to copy`}
      onClick={() => void copy(branch)}
    >
      {branch}
      {worktree && ` · ${worktree}`}
      {/* In the gap after the name, so nothing beside it moves. */}
      <span
        className="t-icon-swap absolute! top-1/2 left-full ml-1 -translate-y-1/2"
        data-state={copied ? "b" : "a"}
        aria-hidden="true"
      >
        <span className="t-icon inline-flex" data-icon="b">
          <Check size={12} className="text-highlight" />
        </span>
      </span>
    </button>
  );
}

function docRouteFromStateClick(
  event: MouseEvent<HTMLElement>,
  {
    taskRef,
    knownDocPaths,
  }: { taskRef: string; knownDocPaths: readonly string[] },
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
    baseDocPath: "state.md",
    knownDocPaths,
    taskRef,
  });
}

function hasCapturedTokens(totals: TokenTotals): boolean {
  return (
    totals.inputTokens > 0 ||
    totals.outputTokens > 0 ||
    totals.cacheCreationInputTokens > 0 ||
    totals.cacheReadInputTokens > 0
  );
}

function sessionTokenLine(session: SessionTimelineItem["session"]): string {
  if (hasCapturedTokens(session.tokenTotals)) {
    return `${formatTokensCompact(session.tokenTotals.inputTokens)} in · ${formatTokensCompact(session.tokenTotals.outputTokens)} out`;
  }
  if (session.contextTokens) {
    return formatContextUsage(session.contextTokens);
  }
  return "tokens unavailable";
}

function sessionCostUsd(
  session: Pick<
    SessionTimelineItem["session"],
    "tool" | "model" | "tokenTotals"
  >,
): number | null {
  return costFromSessions([session]).totalUsd;
}
