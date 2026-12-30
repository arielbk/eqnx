import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type CSSProperties } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useMatch,
} from "react-router";
import { TasksView } from "./pages/TasksPage.tsx";
import { TaskPage } from "./pages/TaskPage.tsx";
import { traceApiOrigin } from "./lib/api-origin.ts";
import {
  CloudAccountContext,
  CloudSession,
  returningSource,
  useCloudSessionState,
} from "./lib/cloud-session.ts";
import { createQueryClient, queryClient } from "./lib/query-client.ts";
import { useServerSyncOnFocus, useTasks } from "./lib/api.ts";
import { useBoardUsage } from "./lib/usage.ts";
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
import { SkeletonWait } from "./components/SkeletonReveal.tsx";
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
  useBoardUsage(taskRef, document?.params["*"]);

  // Share one polling query between the sidebar and the directory.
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

  if (pathname === "/") {
    // Existing bookmarks like /?project=web still open the filtered directory.
    return <Navigate to={`/tasks${search}`} replace />;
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

/** The board as it looks before anything has loaded. */
function WaitingBoard({ source }: { source: TraceDataSource }) {
  const [client] = useState(() => createQueryClient());
  return (
    <QueryClientProvider client={client}>
      <TraceDataSourceProvider source={source}>
        <BrowserRouter>
          <Board />
        </BrowserRouter>
      </TraceDataSourceProvider>
    </QueryClientProvider>
  );
}

/** A hosted build shows one account at a time, and nothing before it knows whose. */
function CloudApp({ session }: { session: CloudSession }) {
  useEffect(() => session.start(), [session]);
  const state = useCloudSessionState(session);
  const [returning] = useState(() => returningSource(session.origin));
  // Only the first check: after that, whoever was here may have left.
  const [answered, setAnswered] = useState(false);
  if (!answered && state.status !== "loading") setAnswered(true);
  if (state.status === "loading" && returning && !answered) {
    return <WaitingBoard source={returning} />;
  }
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
  if (session) {
    return (
      <SkeletonWait>
        <CloudApp session={session} />
      </SkeletonWait>
    );
  }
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
