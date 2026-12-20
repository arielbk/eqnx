import { useId, useRef, useState, type MouseEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Folder,
  GitBranch,
} from "lucide-react";
import { Link, useNavigate, useParams } from "react-router";
import type { ParsedStateMd } from "@trace/core";
import {
  costFromSessions,
  freshTokenTotal,
  resumeCommand,
  type LastWorkedOn,
  type StateAuthor,
  type TaskTimeline,
  type TaskTimelineItem,
  type TokenTotals,
} from "@trace/core/browser";
import { AppHeader } from "../components/AppHeader.tsx";
import {
  LatestDocs,
  TaskDocsList,
  TaskDocRow,
  isDocNewer,
  countNewerDocs,
} from "../components/LatestDocs.tsx";
import { TaskUsage } from "../components/TaskUsage.tsx";
import { ToolMark, TOOL_COLORS, TOOL_LABELS } from "../components/ToolMark.tsx";
import { CopyPromptButton } from "../components/CopyPromptButton.tsx";
import { DocViewerSheet } from "../components/DocViewerSheet.tsx";
import { ReEnterButton } from "../components/ReEnterButton.tsx";
import { useClipboardCopy } from "../components/useClipboardCopy.ts";
import { TaskActionsMenu } from "../components/TaskActionsMenu.tsx";
import { ArchiveSuggestionCallout } from "../components/ArchiveSuggestion.tsx";
import { LocalConnectionBadge } from "../components/LocalTraceConnection.tsx";
import {
  SkeletonReveal,
  useSkeletonReveal,
} from "../components/SkeletonReveal.tsx";
import { cn } from "../lib/utils.ts";
import {
  formatContextUsage,
  formatModelName,
  formatRelativeTime,
  formatTokenBreakdown,
  formatTokensCompact,
  formatUsd,
  truncatePath,
} from "../format.ts";
import {
  HttpError,
  useArchiveTask,
  useTaskTimeline,
  useUnarchiveTask,
  useDismissArchiveSuggestion,
} from "../lib/api.ts";
import { resolveTaskDocLink } from "../lib/doc-link-resolver.ts";
import { useTraceDataSource } from "../lib/trace-data-source.ts";

export function TaskPage() {
  const { id = "", "*": routeDocPath } = useParams();
  const navigate = useNavigate();
  const query = useTaskTimeline(id);
  const archiveMutation = useArchiveTask();
  const unarchiveMutation = useUnarchiveTask();
  const dismissSuggestionMutation = useDismissArchiveSuggestion();

  const reveal = useSkeletonReveal(!query.isLoading);

  if (query.error instanceof HttpError && query.error.status === 404)
    return (
      <main>
        <p>Task not found.</p>
      </main>
    );

  const data = query.data;
  return (
    <SkeletonReveal state={reveal} skeleton={<TaskDetailSkeleton />}>
      {data ? (
        <TaskTimelineView
          key={data.task.id}
          timeline={data}
          routedDocPath={routeDocPath ?? null}
          onOpenDoc={(path) => navigate(docRoute(data.task.slug, path))}
          onNavigateDocRoute={(route) => navigate(route)}
          onCloseDoc={() =>
            navigate(`/task/${encodeURIComponent(data.task.slug)}`)
          }
          onArchive={() => archiveMutation.mutate(id)}
          onUnarchive={() => unarchiveMutation.mutate(id)}
          onDismissArchiveSuggestion={() =>
            dismissSuggestionMutation.mutate(id)
          }
        />
      ) : null}
    </SkeletonReveal>
  );
}

function TaskDetailSkeleton() {
  return (
    <main className="task-detail-skeleton max-w-[1600px] mx-auto flex flex-col gap-8 px-5 pt-12 pb-10 md:px-10 xl:px-14">
      <div className="flex flex-col gap-3">
        <span className="t-skel-bar h-8 w-96 max-w-full" />
        <span className="t-skel-bar h-5 max-w-[600px]" />
        <span className="t-skel-bar h-4 w-32" />
      </div>
      <span className="t-skel-bar h-48 rounded-[10px]" />
      <div className="grid gap-3.5 lg:grid-cols-[1.42fr_1fr]">
        <span className="t-skel-bar h-72 rounded-[10px]" />
        <span className="t-skel-bar h-72 rounded-[10px]" />
      </div>
      <span className="t-skel-bar h-4 w-60 max-w-full" />
    </main>
  );
}

const tabs = [
  { id: "session", name: "Sessions" },
  { id: "doc", name: "Docs" },
  { id: "all", name: "History" },
] as const;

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
function buildTimelineTree(items: TaskTimelineItem[]): TimelineRoot[] {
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

// "3 subagents · 412.0K tokens" — the disclosure header summarising a root's
// fan. The count segment reports subagents only (falling back to the total
// session count when the fan has none), while the token total sums fresh spend
// across EVERY child — subagents and spawned alike — so the figure stays correct
// once spawned attribution lands.
function fanOutLabel(children: SessionTimelineItem[]) {
  const subagents = children.filter(
    (c) => c.session.origin === "subagent",
  ).length;
  const countSegment =
    subagents > 0
      ? `${subagents} subagent${subagents > 1 ? "s" : ""}`
      : `${children.length} session${children.length > 1 ? "s" : ""}`;
  const tokenTotal = children.reduce(
    (sum, c) => sum + freshTokenTotal(c.session.tokenTotals),
    0,
  );
  return {
    count: countSegment,
    label: `${countSegment} · ${formatTokensCompact(tokenTotal)} tokens`,
  };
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
  onDismissArchiveSuggestion,
}: {
  timeline: TaskTimeline;
  now?: Date;
  archivedAt?: string | null;
  routedDocPath?: string | null;
  onOpenDoc?: (path: string) => void;
  onNavigateDocRoute?: (route: string) => void;
  onCloseDoc?: () => void;
  onArchive?: () => void | Promise<void>;
  onUnarchive?: () => void | Promise<void>;
  onDismissArchiveSuggestion?: () => void | Promise<void>;
}) {
  const source = useTraceDataSource();
  const archivedAt =
    archivedAtProp !== undefined ? archivedAtProp : timeline.task.archivedAt;
  const isArchived = archivedAt !== null;

  const activityId = useId();
  const [tab, setTab] = useState<(typeof tabs)[number]["id"]>("session");
  // Subagent fans start collapsed and are tracked by their root session id.
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(
    {},
  );
  const [localSelectedDocPath, setLocalSelectedDocPath] = useState<
    string | null
  >(null);
  const selectedDocPath =
    routedDocPath === undefined ? localSelectedDocPath : routedDocPath;
  const docTriggerRef = useRef<HTMLElement | null>(null);

  function openDoc(trigger: HTMLElement, path: string) {
    docTriggerRef.current = trigger;
    if (onOpenDoc) {
      onOpenDoc(path);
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

  const sessionCount = timeline.items.filter(
    (item) => item.type === "session",
  ).length;
  const docCount = timeline.items.filter((item) => item.type === "doc").length;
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
    const target = event.target;
    const anchor = target instanceof Element ? target.closest("a[href]") : null;
    if (anchor instanceof HTMLElement) {
      docTriggerRef.current = anchor;
    }
    onNavigateDocRoute(route);
  }

  const smallTask = sessionCount <= 3;
  const roots = buildTimelineTree(timeline.items.slice().reverse());
  const sessions = roots.filter((root) => root.kind === "session");
  const maxTokens = sessions.reduce(
    (max, root) => Math.max(max, groupTokens(root)),
    0,
  );
  const projectsRoute = isArchived ? "/archived" : "/tasks";
  const projectHref = `${projectsRoute}?project=${encodeURIComponent(timeline.task.projectSlug)}`;

  function viewSession(id: string) {
    // The latest entry can be a child. Focus its root so the entire group is in view.
    const root = sessions.find(
      (root) =>
        root.item.session.id === id ||
        root.children.some((child) => child.session.id === id),
    );
    if (!root) return;
    const rootId = root.item.session.id;
    setTab("session");
    if (rootId !== id)
      setExpandedGroups((current) => ({ ...current, [rootId]: true }));
    requestAnimationFrame(() => {
      const row = document.getElementById(`${activityId}-${rootId}`);
      row?.focus({ preventScroll: true });
      row?.scrollIntoView?.({ block: "center" });
    });
  }

  function activityList(items: TimelineRoot[]) {
    return (
      <ol
        className={cn(
          "m-0 list-none p-0 divide-y",
          smallTask
            ? "border-t border-line divide-line"
            : "divide-border-subtle",
        )}
      >
        {items.map((root) => {
          if (root.kind === "doc")
            return (
              <TaskDocRow
                key={`doc:${root.item.doc.path}`}
                item={root.item}
                now={now}
                newer={isDocNewer(root.item, timeline.stateUpdatedAt)}
                onOpenDoc={openDoc}
              />
            );
          const id = root.item.session.id;
          return (
            <SessionRootRow
              key={id}
              id={`${activityId}-${id}`}
              root={root}
              compact={smallTask}
              maxTokens={maxTokens}
              expanded={!!expandedGroups[id]}
              onToggle={() =>
                setExpandedGroups((current) => ({
                  ...current,
                  [id]: !current[id],
                }))
              }
              now={now}
            />
          );
        })}
      </ol>
    );
  }

  return (
    <main className="@container mx-auto w-full max-w-[1600px] wrap-anywhere">
      <div className="flex flex-col gap-6 px-5 pb-10 md:gap-8 md:pt-12 @min-[680px]:px-10 @min-[1040px]:px-14">
        <div className="md:hidden">
          <AppHeader
            project={timeline.task.projectSlug}
            projectHref={projectHref}
            context={timeline.task.slug}
            bordered={false}
            aside={
              source.capabilities.account ? undefined : <LocalConnectionBadge />
            }
            showAccount={source.capabilities.account}
          />
          <Link
            to={projectsRoute}
            className="inline-flex items-center gap-1.5 font-mono text-crumb text-text-muted no-underline hover:text-accent"
          >
            <ArrowLeft size={13} aria-hidden="true" />
            {isArchived ? "Archived" : "All tasks"}
          </Link>
        </div>
        <div>
          <div className="flex flex-col items-start justify-between gap-5 @min-[580px]:flex-row @min-[580px]:gap-6">
            <div className="flex min-w-0 flex-col gap-2.5">
              <h1
                title={`Last active ${formatRelativeTime(timeline.lastActivityAt, now)}`}
                className="m-0 text-[24px] leading-[30px] font-bold tracking-[-0.02em] text-heading md:text-page-title md:leading-[34px]"
              >
                {timeline.task.title}
              </h1>
              {timeline.task.description ? (
                <p
                  data-testid="task-description"
                  className="m-0 max-w-[600px] text-[14px] leading-[21px] text-text-muted"
                >
                  {timeline.task.description}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-x-[18px] gap-y-2 pt-1 font-mono text-[12px] leading-4 text-secondary">
                <Link
                  to={projectHref}
                  className="inline-flex min-w-0 items-center gap-1.5 no-underline hover:text-highlight"
                >
                  <Folder
                    size={13}
                    className="shrink-0 text-subtle"
                    aria-hidden="true"
                  />
                  {timeline.task.projectSlug}
                </Link>
                {timeline.lastWorkedOn && (
                  <LastWorkedOnContext lastWorkedOn={timeline.lastWorkedOn} />
                )}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <ReEnterButton
                title={timeline.task.title}
                slug={timeline.task.slug}
                className="h-8 rounded-sm border-accent! px-3 text-[13px] leading-4 text-highlight [&_.t-icon-swap]:hidden"
              />
              {source.capabilities.taskMutations && (
                <TaskActionsMenu
                  taskRef={timeline.task.slug}
                  timeline={timeline}
                  isArchived={isArchived}
                  onArchive={onArchive}
                  onUnarchive={onUnarchive}
                  className="w-10 rounded-sm bg-transparent"
                />
              )}
            </div>
          </div>
          {timeline.archiveSuggested &&
          !isArchived &&
          source.capabilities.taskMutations &&
          onArchive &&
          onDismissArchiveSuggestion ? (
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
          ) : null}
        </div>
        <LeftOffPanel
          task={timeline.task}
          sessionCount={sessionCount}
          docCount={docCount}
          state={timeline.state}
          updatedAt={timeline.stateUpdatedAt}
          stateAuthor={timeline.stateAuthor}
          stale={timeline.stateStale}
          newerCount={countNewerDocs(timeline)}
          now={now}
          onDocLinkClick={navigateStateDocLink}
        />
        <div
          className={cn(
            "grid grid-cols-1 gap-3.5",
            docCount > 0 &&
              "@min-[1040px]:grid-cols-[minmax(0,1.42fr)_minmax(0,1fr)]",
          )}
        >
          {docCount > 0 && (
            <LatestDocs
              timeline={timeline}
              now={now}
              onOpenDoc={openDoc}
              onViewAll={
                smallTask
                  ? undefined
                  : () => {
                      setTab("doc");
                      const button = document.getElementById(
                        `${activityId}-tab-doc`,
                      );
                      button?.focus({ preventScroll: true });
                      button?.scrollIntoView?.({ block: "start" });
                    }
              }
            />
          )}
          <TaskUsage timeline={timeline} now={now} onViewSession={viewSession}>
            {smallTask && sessions.length > 0 ? activityList(sessions) : null}
          </TaskUsage>
        </div>
        {!smallTask && (
          <section aria-label="Activity">
            <div
              className="flex gap-7 border-b border-line"
              role="tablist"
              aria-label="Activity"
            >
              {tabs.map(({ id, name }, index) => {
                const count =
                  id === "session"
                    ? sessionCount
                    : id === "doc"
                      ? docCount
                      : undefined;
                const selected = id === tab;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-label={count === undefined ? name : `${name} ${count}`}
                    id={`${activityId}-tab-${id}`}
                    aria-controls={`${activityId}-panel`}
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    className={cn(
                      "cursor-pointer scroll-mt-6 border-b-2 pt-2 pb-[11px] text-[13px] leading-4 hover:text-heading",
                      selected
                        ? "border-text font-semibold text-heading"
                        : "border-transparent font-medium text-text-muted",
                    )}
                    onClick={() => setTab(id)}
                    onKeyDown={(event) => {
                      const next = {
                        ArrowRight: (index + 1) % tabs.length,
                        ArrowLeft: (index - 1 + tabs.length) % tabs.length,
                        Home: 0,
                        End: tabs.length - 1,
                      }[event.key];
                      if (next === undefined) return;
                      event.preventDefault();
                      const id = tabs[next]!.id;
                      setTab(id);
                      document
                        .getElementById(`${activityId}-tab-${id}`)
                        ?.focus();
                    }}
                  >
                    {name}
                    {count !== undefined && (
                      <span className="ml-1 font-mono text-[12px] font-normal text-subtle">
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div
              id={`${activityId}-panel`}
              role="tabpanel"
              aria-labelledby={`${activityId}-tab-${tab}`}
              tabIndex={0}
              className="mt-1"
            >
              {tab === "doc" ? (
                <TaskDocsList
                  timeline={timeline}
                  now={now}
                  onOpenDoc={openDoc}
                />
              ) : (
                activityList(tab === "all" ? roots : sessions)
              )}
            </div>
          </section>
        )}
      </div>
      <AnimatePresence onExitComplete={() => docTriggerRef.current?.focus()}>
        {selectedDocPath !== null ? (
          <DocViewerSheet
            key={selectedDocPath}
            taskRef={timeline.task.slug}
            docPath={selectedDocPath}
            knownDocPaths={knownDocPaths}
            promoted={promotedDocs.get(selectedDocPath)}
            canMoveToRepo={
              Boolean(timeline.task.projectRoot) &&
              knownDocPaths.includes(selectedDocPath)
            }
            onMoved={(path) => {
              if (onOpenDoc) onOpenDoc(path);
              else setLocalSelectedDocPath(path);
            }}
            triggerRef={docTriggerRef}
            onNavigateDocRoute={onNavigateDocRoute}
            onOpenChange={(open) => {
              if (!open) closeDoc();
            }}
          />
        ) : null}
      </AnimatePresence>
    </main>
  );
}

type SessionRoot = Extract<TimelineRoot, { kind: "session" }>;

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

function SessionVolume({
  root,
  maxTokens,
}: {
  root: SessionRoot;
  maxTokens: number;
}) {
  const { session } = root.item;
  const parent = freshTokenTotal(session.tokenTotals);
  const total = groupTokens(root);
  if (!total) return null;
  const label = `${total} tokens · ${parent} in this session · ${total - parent} in child sessions`;
  return (
    <div
      title={label}
      aria-label={label}
      role="img"
      className="hidden w-[240px] shrink-0 items-center gap-3 @min-[760px]:flex"
    >
      <div
        className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-line"
        style={{ color: TOOL_COLORS[session.tool] }}
      >
        <div
          className="bg-current"
          style={{ width: `${(parent / maxTokens) * 100}%` }}
        />
        <div
          className="bg-current opacity-45"
          style={{ width: `${((total - parent) / maxTokens) * 100}%` }}
        />
      </div>
      <span className="w-11 text-right font-mono text-[12px] leading-4 text-secondary">
        {total >= 1000 && total < 1_000_000
          ? `${Math.round(total / 1000)}K`
          : formatTokensCompact(total)}
      </span>
    </div>
  );
}

function SessionRootRow({
  id,
  root,
  compact,
  maxTokens,
  expanded,
  onToggle,
  now,
}: {
  id: string;
  root: SessionRoot;
  compact: boolean;
  maxTokens: number;
  expanded: boolean;
  onToggle: () => void;
  now?: Date;
}) {
  const { item, children } = root;
  const { session } = item;
  const [isHovered, setIsHovered] = useState(false);
  const [resumeFocused, setResumeFocused] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const title =
    item.sessionName ?? sessionChildTitle(session) ?? "Untitled session";
  const originBadge = item.sessionName && sessionOriginBadge(session);
  const collapsible = compact && !children.length && !item.fromAnotherMachine;
  const disclosure = fanOutLabel(children);
  const canResume = session.origin === "root" && !item.fromAnotherMachine;
  const command = canResume ? resumeCommand(session) : null;
  const showResume = command && (isHovered || resumeFocused);

  return (
    <li
      id={id}
      tabIndex={-1}
      className={cn(
        "relative focus-visible:outline-highlight",
        compact ? "pt-[14px] not-last:pb-3" : "py-3",
      )}
      data-testid="timeline-session-row"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div
        className={cn(
          "flex items-center",
          compact ? "gap-2 pt-5" : "gap-3 @min-[580px]:gap-4",
        )}
      >
        <ToolMark tool={session.tool} size={compact ? 12 : 14} />
        <div className="min-w-0 flex-1">
          {collapsible ? (
            <button
              type="button"
              className="flex w-full cursor-pointer items-center justify-between gap-2 text-left text-[12.5px] leading-[17px] hover:text-highlight"
              aria-expanded={showDetails}
              onClick={() => setShowDetails(!showDetails)}
            >
              <span className={cn(!showDetails && "truncate")}>{title}</span>
              <ArrowRight
                size={12}
                className={cn(
                  "shrink-0 text-subtle transition-transform motion-reduce:transition-none",
                  showDetails && "rotate-90",
                )}
                aria-hidden="true"
              />
            </button>
          ) : (
            <div className="text-[14px] font-medium leading-[18px]">
              {title}
            </div>
          )}
          <div
            className={cn(
              "mt-[3px] text-[12px] leading-4 text-subtle",
              collapsible && !showDetails && "hidden",
            )}
          >
            {session.model && <>{formatModelName(session.model)} · </>}
            {originBadge && <>{originBadge} · </>}
            {item.fromAnotherMachine && (
              <>
                <span title="The transcript is on another machine">
                  Other machine
                </span>{" "}
                ·{" "}
              </>
            )}
            <span title={formatTokenBreakdown(session.tokenTotals)}>
              <SessionTokenAndCost session={session} />
            </span>
            {children.length > 0 && (
              <>
                {" "}
                ·{" "}
                <button
                  type="button"
                  onClick={onToggle}
                  aria-expanded={expanded}
                  aria-label={disclosure.label}
                  title={disclosure.label}
                  className="inline-flex cursor-pointer items-center gap-0.5 hover:text-text"
                >
                  {disclosure.count}
                  <ChevronRight
                    className={cn(
                      "transition-transform motion-reduce:transition-none",
                      expanded && "rotate-90",
                    )}
                    size={12}
                    aria-hidden="true"
                  />
                </button>
              </>
            )}
          </div>
        </div>
        {!compact && <SessionVolume root={root} maxTokens={maxTokens} />}
        <div
          className={cn(
            "flex shrink-0 items-center justify-between",
            compact
              ? "absolute inset-x-0 top-[14px] text-[11px] leading-[14px]"
              : "relative w-16 justify-end font-mono text-[12px] leading-4 [@media(hover:none)]:flex-col [@media(hover:none)]:gap-1",
          )}
        >
          <div
            className={cn(
              "t-text-swap whitespace-nowrap text-subtle",
              !compact &&
                showResume &&
                "is-exit [@media(hover:none)]:opacity-100! [@media(hover:none)]:filter-none! [@media(hover:none)]:transform-none!",
            )}
            data-testid="timeline-row-time"
          >
            {compact && "Session · "}
            <time
              dateTime={item.createdAt}
              title={`${item.createdAt} · ${formatRelativeTime(item.createdAt, now)}`}
            >
              {formatTaskDate(item.createdAt)}
            </time>
          </div>
          {command && (
            <span
              data-testid="timeline-row-resume"
              onFocus={() => setResumeFocused(true)}
              onBlur={() => setResumeFocused(false)}
              className={cn(
                "absolute right-0 t-text-swap font-sans",
                !compact && "[@media(hover:none)]:static",
                !showResume &&
                  "is-exit pointer-events-none [@media(hover:none)]:opacity-100! [@media(hover:none)]:filter-none! [@media(hover:none)]:transform-none! [@media(hover:none)]:pointer-events-auto",
              )}
            >
              <CopyPromptButton
                label="Resume"
                copyLabel="Copy resume command"
                value={command}
                className="h-[24px] w-16 rounded-sm text-[11px] justify-center [&_.t-icon-swap]:hidden"
              />
            </span>
          )}
        </div>
      </div>
      {children.length > 0 && (
        <SubagentGroup childItems={children} expanded={expanded} />
      )}
    </li>
  );
}

// Shared "Smooth ease out" curve — the transitions.dev token also used by the
// doc viewer sheet, so panel-style reveals across the app feel of a piece.
const subagentLaneEase: [number, number, number, number] = [0.22, 1, 0.36, 1];

function SubagentGroup({
  childItems,
  expanded,
}: {
  childItems: SessionTimelineItem[];
  expanded: boolean;
}) {
  const shouldReduceMotion = useReducedMotion();
  return (
    <div className="ml-[30px]">
      <AnimatePresence initial={false}>
        {expanded ? (
          <motion.div
            key="lane"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={
              shouldReduceMotion
                ? { duration: 0 }
                : { duration: 0.24, ease: subagentLaneEase }
            }
            // The height tween needs overflow:hidden, but that also clips each
            // child row's leftward hover bleed (-ml-3). Widen the clip box with
            // matching horizontal padding + negative margin so the bleed shows.
            className="px-3 -mx-3"
            style={{ overflow: "hidden" }}
          >
            <ul className="list-none m-0 p-0 mt-2 flex flex-col gap-1">
              {childItems.map((child) => (
                <SubagentChildRow
                  key={`session:${child.session.id}`}
                  item={child}
                />
              ))}
            </ul>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

// One compact child row inside a subagent lane. Leads with the subagent type
// (or the spawned session's name), tags spawned sessions, and demotes model +
// token spend to a single muted meta line.
function SubagentChildRow({ item }: { item: SessionTimelineItem }) {
  const { session } = item;
  const isSpawned = session.origin === "spawned";
  const title =
    item.sessionName ??
    sessionChildTitle(session) ??
    truncatePath(session.transcriptPath);
  const tokenLine = sessionTokenLine(session);
  const metaPrefix = [
    session.model ? formatModelName(session.model) : null,
    tokenLine,
  ]
    .filter(Boolean)
    .join(" · ");
  // The kind badge only earns its place when the row leads with the session's
  // own captured name. For a nameless child the title is already derived from
  // the origin/type (sessionChildTitle), so the badge would just repeat it.
  const kindBadge = item.sessionName
    ? isSpawned
      ? "spawned"
      : (session.subagentType ?? null)
    : null;

  return (
    <li className="grid grid-cols-[1rem_minmax(0,1fr)] gap-2.5 items-start py-1.5 hover:bg-surface">
      <div className="flex justify-center pt-px">
        <ToolMark tool={session.tool} size={13} />
      </div>
      <div className="min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[13px] font-semibold text-text">{title}</span>
          {kindBadge ? (
            <span className="inline-flex items-center font-mono text-[9px] font-bold uppercase tracking-wider leading-relaxed px-1.5 rounded text-chip-text bg-chip-bg border border-chip-border">
              {kindBadge}
            </span>
          ) : null}
        </div>
        <div
          className="mt-1 font-mono text-[10.5px] text-text-muted tabular-nums wrap-anywhere"
          title={formatTokenBreakdown(session.tokenTotals)}
        >
          {metaPrefix}
          <SessionCostSuffix session={session} />
        </div>
      </div>
    </li>
  );
}

export function LeftOffPanel({
  task,
  sessionCount = 0,
  docCount = 0,
  state,
  updatedAt,
  stateAuthor,
  stale,
  newerCount = 0,
  now,
  onDocLinkClick,
}: {
  task?: TaskTimeline["task"];
  sessionCount?: number;
  docCount?: number;
  state?: ParsedStateMd;
  updatedAt?: string;
  stateAuthor?: StateAuthor;
  stale?: boolean;
  newerCount?: number;
  now?: Date;
  onDocLinkClick?: (event: MouseEvent<HTMLElement>) => void;
}) {
  const hasFooter = Boolean(updatedAt || stateAuthor || stale || newerCount);
  const showNext = !state || Boolean(state.nextStep);
  const author = stateAuthor && TOOL_LABELS[stateAuthor.tool];
  const model = stateAuthor?.model && formatModelName(stateAuthor.model);
  const authorLabel = `Last written by ${author}${model ? ` · ${model}` : ""}`;
  return (
    <section
      data-testid="state-card"
      aria-label="Current state"
      onClick={onDocLinkClick}
      className="flex flex-col gap-[18px] rounded-[10px] bg-state p-5 @min-[580px]:px-[26px] @min-[580px]:py-6 @min-[1040px]:flex-row @min-[1040px]:gap-10"
    >
      <div className="flex min-w-0 max-w-[720px] flex-col gap-3 text-[13px] leading-[21px] text-secondary @min-[1040px]:basis-[720px]">
        {state ? (
          <>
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
            {(
              [
                ["Decisions made", state.decisions],
                ["Open questions", state.openQuestions],
              ] as const
            ).map(
              ([label, entries]) =>
                entries.length > 0 && (
                  <div key={label}>
                    <h3 className="mb-1 font-semibold text-text">{label}</h3>
                    <ul className="list-disc space-y-1 pl-4 marker:text-subtle">
                      {entries.map((entry, i) => (
                        <li
                          key={i}
                          className="state-inline"
                          dangerouslySetInnerHTML={{ __html: entry }}
                        />
                      ))}
                    </ul>
                  </div>
                ),
            )}
          </>
        ) : (
          <>
            <h2 className="m-0 text-[17px] font-semibold leading-[25px] text-text-muted">
              No state yet
            </h2>
            <p className="m-0">
              State gets written when a session wraps up.
              {sessionCount + docCount > 0 &&
                ` This task has ${sessionCount} ${sessionCount === 1 ? "session" : "sessions"} and ${docCount} ${docCount === 1 ? "doc" : "docs"}.`}
            </p>
          </>
        )}
      </div>
      {(showNext || hasFooter) && (
        <div className="flex flex-col gap-2.5 border-t border-line pt-4 @min-[580px]:flex-row @min-[580px]:flex-wrap @min-[580px]:items-baseline @min-[580px]:gap-3.5 @min-[1040px]:min-w-[300px] @min-[1040px]:flex-1 @min-[1040px]:flex-col @min-[1040px]:flex-nowrap @min-[1040px]:items-stretch @min-[1040px]:gap-2.5 @min-[1040px]:border-t-0 @min-[1040px]:border-l @min-[1040px]:pt-0 @min-[1040px]:pl-7">
          {showNext && (
            <>
              <h3 className="m-0 text-[12px] font-medium leading-4 text-highlight">
                Next
              </h3>
              {state?.nextStep ? (
                <div
                  data-testid="state-next-step"
                  className="left-off-prose min-w-0 text-[15px] font-medium leading-[22px]"
                  dangerouslySetInnerHTML={{ __html: state.nextStep }}
                />
              ) : (
                <>
                  <p className="m-0 text-[15px] font-medium leading-[22px]">
                    Ask an agent to write the state, or re-enter and it will
                    offer to.
                  </p>
                  {task && (
                    <CopyPromptButton
                      label="Copy state prompt"
                      copyLabel="Copy state prompt"
                      value={`Write the state for the eqnx task "${task.title}" (${task.slug}) using the task's sessions and docs. Include the current state and next step.`}
                      className="mt-auto w-fit rounded-sm border-border-strong! bg-transparent px-3 py-[7px] text-[12px] font-medium leading-4 text-text hover:text-highlight [&_.t-icon-swap]:hidden"
                    />
                  )}
                </>
              )}
            </>
          )}
          {state && hasFooter && (
            <div
              data-testid="state-context"
              className="flex flex-wrap gap-x-3 gap-y-1.5 text-[12px] leading-4 text-subtle @min-[580px]:ml-auto @min-[1040px]:mt-auto @min-[1040px]:ml-0 @min-[1040px]:flex-col @min-[1040px]:pt-2.5"
            >
              {(newerCount > 0 || stale) && (
                <span
                  data-testid="state-stale-badge"
                  role="status"
                  className="inline-flex items-center gap-1.5 text-amber"
                >
                  <span
                    className="size-1.5 shrink-0 rounded-full bg-amber"
                    aria-hidden="true"
                  />
                  {newerCount > 0
                    ? `${newerCount} ${newerCount === 1 ? "doc" : "docs"} newer than this`
                    : "Docs changed since snapshot"}
                </span>
              )}
              <span>
                {updatedAt && (
                  <>
                    Written{" "}
                    <time
                      dateTime={updatedAt}
                      data-testid="state-recency"
                      title={`Prose written ${updatedAt} · ${formatRelativeTime(updatedAt, now)}`}
                    >
                      {formatTaskDate(updatedAt)}
                    </time>
                  </>
                )}
                {updatedAt && author && " · "}
                {author && (
                  <span
                    data-testid="state-author"
                    aria-label={authorLabel}
                    title={authorLabel}
                  >
                    {model || author}
                  </span>
                )}
              </span>
            </div>
          )}
        </div>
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
  const content = (
    <>
      {branch ? (
        // Confirm the copy in the icon slot, so the branch name stays put
        // and the line keeps its width.
        <span
          className="t-icon-swap shrink-0 place-items-center"
          data-state={copied ? "b" : "a"}
          aria-hidden="true"
        >
          <span className="t-icon inline-flex" data-icon="a">
            <GitBranch
              size={13}
              className="text-tag-doc"
              data-testid="last-work-icon"
            />
          </span>
          <span className="t-icon inline-flex" data-icon="b">
            <Check size={13} className="text-highlight" />
          </span>
        </span>
      ) : (
        <GitBranch
          size={13}
          className="shrink-0 text-tag-doc"
          data-testid="last-work-icon"
          aria-hidden="true"
        />
      )}
      {branch && <span>{branch}</span>}
      {worktree && (
        <span>
          {branch && "· "}
          {worktree}
        </span>
      )}
    </>
  );
  return branch ? (
    <button
      type="button"
      data-testid="last-work-context"
      className="inline-flex min-w-0 cursor-pointer items-center gap-1.5 text-left hover:text-highlight"
      aria-label={copied ? `Copied branch ${branch}` : `Copy branch ${branch}`}
      title={`Copy branch ${branch}`}
      onClick={() => void copy(branch)}
    >
      {content}
    </button>
  ) : (
    <span
      data-testid="last-work-context"
      className="inline-flex min-w-0 items-center gap-1.5"
      title={`Last worked on ${worktree}`}
    >
      {content}
    </span>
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

function SessionTokenAndCost({
  session,
}: {
  session: SessionTimelineItem["session"];
}) {
  return (
    <>
      {sessionTokenLine(session)}
      <SessionCostSuffix session={session} />
    </>
  );
}

function SessionCostSuffix({
  session,
}: {
  session: Pick<
    SessionTimelineItem["session"],
    "tool" | "model" | "tokenTotals"
  >;
}) {
  const totalUsd = sessionCostUsd(session);
  if (totalUsd === null) return null;
  return (
    <>
      {" · "}
      <span data-testid="session-cost">{formatUsd(totalUsd)}</span>
    </>
  );
}
