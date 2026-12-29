import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, type CSSProperties } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useMatch,
} from "react-router";
import { TasksView } from "./pages/TasksPage.tsx";
import { TaskDetailSkeleton, TaskPage } from "./pages/TaskPage.tsx";
import { traceApiOrigin } from "./lib/api-origin.ts";
import {
  CloudAccountContext,
  CloudSession,
  useCloudSessionState,
} from "./lib/cloud-session.ts";
import { queryClient } from "./lib/query-client.ts";
import { useServerSyncOnFocus, useTasks } from "./lib/api.ts";
import { readPreference, savePreference } from "./lib/board-preferences.ts";
import { byActivityDesc, visibleTasks } from "./lib/task-list.ts";
import { usePanel, usePanelPace } from "./lib/motion.ts";
import {
  useDesktopRail,
  useDocLayout,
  useWideSidebar,
} from "./lib/use-desktop-rail.ts";
import { useDocList, useSidebar } from "./lib/use-sidebar.ts";
import { Sidebar } from "./components/Sidebar.tsx";
import "./components/panels.css";
import { TaskShelf } from "./components/TaskShelf.tsx";
import { TopBar } from "./components/TopBar.tsx";
import { CloudGate } from "./components/CloudGate.tsx";
import { ConnectedAppsPage } from "./pages/ConnectedAppsPage.tsx";
import {
  defaultTraceDataSource,
  TraceDataSourceProvider,
  useTraceDataSource,
  type TraceDataSource,
} from "./lib/trace-data-source.ts";

function Board() {
  const source = useTraceDataSource();
  const desktop = useDesktopRail();
  const { pathname, search } = useLocation();
  const detail = useMatch("/task/:id");
  const document = useMatch("/task/:id/docs/*");
  const taskRef = (detail ?? document)?.params.id;
  const { taskDetails, sync } = source.capabilities;
  useServerSyncOnFocus(sync);

  // Share one polling query between the sidebar, the directory and the landing route.
  const tasksQuery = useTasks();
  const tasks = tasksQuery.data ?? [];
  const current =
    taskDetails && taskRef
      ? tasks.find((task) => task.slug === taskRef || task.id === taskRef)
      : undefined;
  // The sidebar switches between tasks, so it only appears beside one, and not
  // until the list loads, so it never flashes in.
  const hasSidebar =
    desktop && taskDetails && Boolean(taskRef) && tasks.length > 0;
  const docLayout = useDocLayout();
  const showsDocList = taskDetails && Boolean(document) && docLayout === "list";
  const splitDoc = Boolean(document) && docLayout === "split";
  const sidebar = useSidebar(hasSidebar, splitDoc);
  const docList = useDocList();
  const wide = useWideSidebar();
  const showsSidebar = hasSidebar && !showsDocList;
  const sidebarPanel = usePanel(
    showsSidebar && sidebar.open,
    [taskRef, docLayout, wide, showsSidebar].join(),
  );
  const pace = usePanelPace(
    splitDoc,
    showsDocList ? docList.open : sidebar.open,
  );
  const sidebarPinned = showsSidebar && sidebar.open && !sidebar.overlay;
  const storageKey = `eqnx.lastTask:${source.key}`;
  useEffect(() => {
    if (current) savePreference(storageKey, current.id);
  }, [storageKey, current]);

  if (pathname === "/") {
    // Existing bookmarks like /?project=web still open the filtered directory.
    const resumes = taskDetails && !search;
    const savedId = resumes ? readPreference(storageKey) : null;
    // A phone always opens on a task, with the list a swipe away.
    const phone = resumes && !desktop;
    if ((savedId || phone) && tasksQuery.isPending) {
      return (
        <>
          {desktop && <TopBar />}
          <div role="status" aria-label="Loading tasks">
            <div
              aria-hidden="true"
              inert
              style={{ "--skel-delay": "150ms" } as CSSProperties}
            >
              <TaskDetailSkeleton />
            </div>
          </div>
        </>
      );
    }
    const openTasks = visibleTasks(tasks);
    const saved =
      openTasks.find((task) => task.id === savedId) ??
      (phone ? openTasks.sort(byActivityDesc)[0] : undefined);
    return (
      <Navigate
        to={
          saved ? `/task/${encodeURIComponent(saved.slug)}` : `/tasks${search}`
        }
        replace
      />
    );
  }

  return (
    <>
      {/* The same bar on every screen; phones keep their own header. */}
      {desktop && (
        <TopBar
          sidebar={showsDocList ? docList : hasSidebar ? sidebar : undefined}
          taskRef={taskDetails ? taskRef : undefined}
        />
      )}
      <div className="flex" style={{ "--panel-dur": pace } as CSSProperties}>
        {showsSidebar && sidebarPanel.mounted && (
          <Sidebar
            state={sidebar}
            panel={sidebarPanel}
            tasks={tasks}
            current={current}
          />
        )}
        <div className="min-w-0 flex-1">
          <Routes>
            <Route
              path="/tasks"
              element={<TasksView tasksQuery={tasksQuery} />}
            />
            <Route
              path="/archived"
              element={
                <TasksView key="archived" archived tasksQuery={tasksQuery} />
              }
            />
            {taskDetails ? (
              <>
                <Route
                  path="/task/:id"
                  element={
                    <TaskPage known={current} sidebarPinned={sidebarPinned} />
                  }
                />
                <Route
                  path="/task/:id/docs/*"
                  element={
                    <TaskPage
                      sidebarPinned={sidebarPinned}
                      docListOpen={docList.open}
                    />
                  }
                />
              </>
            ) : null}
            {source.capabilities.connectedApps ? (
              <Route path="/connected-apps" element={<ConnectedAppsPage />} />
            ) : null}
            <Route path="*" element={<Navigate to="/tasks" replace />} />
          </Routes>
        </div>
        {!desktop && taskDetails && taskRef && tasks.length > 0 && (
          <TaskShelf tasks={tasks} currentId={current?.id} />
        )}
      </div>
    </>
  );
}

/** A hosted build shows one account at a time, and nothing before it knows whose. */
function CloudApp({ session }: { session: CloudSession }) {
  useEffect(() => session.start(), [session]);
  const state = useCloudSessionState(session);
  if (state.status !== "signed-in") {
    return <CloudGate session={session} state={state} />;
  }
  return (
    // Another account starts from nothing: its own cache, router and page state.
    <CloudAccountContext
      key={state.source.key}
      value={{ session, user: state.user }}
    >
      <QueryClientProvider client={state.queryClient}>
        <TraceDataSourceProvider source={state.source}>
          <BrowserRouter>
            <Board />
          </BrowserRouter>
        </TraceDataSourceProvider>
      </QueryClientProvider>
    </CloudAccountContext>
  );
}

const hostedSession = traceApiOrigin ? new CloudSession(traceApiOrigin) : null;

export function App({
  source = defaultTraceDataSource,
  session = hostedSession,
}: {
  source?: TraceDataSource;
  session?: CloudSession | null;
}) {
  if (session) return <CloudApp session={session} />;
  return (
    <QueryClientProvider client={queryClient}>
      <TraceDataSourceProvider source={source}>
        <BrowserRouter>
          <Board />
        </BrowserRouter>
      </TraceDataSourceProvider>
    </QueryClientProvider>
  );
}
