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
import { TaskPage } from "./pages/TaskPage.tsx";
import { queryClient } from "./lib/query-client.ts";
import { useServerSyncOnFocus, useTasks } from "./lib/api.ts";
import { readPreference, savePreference } from "./lib/board-preferences.ts";
import { usePanel, usePanelPace } from "./lib/motion.ts";
import {
  useDesktopRail,
  useDocLayout,
  useWideSidebar,
} from "./lib/use-desktop-rail.ts";
import { useDocList, useSidebar } from "./lib/use-sidebar.ts";
import { Sidebar } from "./components/Sidebar.tsx";
import "./components/panels.css";
import { TopBar } from "./components/TopBar.tsx";
import { ConnectionRecovery } from "./components/ConnectionRecovery.tsx";
import { LocalTraceConnection } from "./components/LocalTraceConnection.tsx";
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
    const savedId = taskDetails && !search ? readPreference(storageKey) : null;
    if (savedId && tasksQuery.isPending) {
      return (
        <p role="status" className="p-6 text-text-muted">
          Loading tasks…
        </p>
      );
    }
    const saved = tasks.find((task) => task.id === savedId && !task.archivedAt);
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
          sidebar={
            showsDocList ? docList : hasSidebar ? sidebar : undefined
          }
        />
      )}
      <div
        className="flex"
        style={{ "--panel-dur": pace } as CSSProperties}
      >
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
                  element={<TaskPage sidebarPinned={sidebarPinned} />}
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
            <Route path="*" element={<Navigate to="/tasks" replace />} />
          </Routes>
        </div>
      </div>
    </>
  );
}

function AppRoutes() {
  const source = useTraceDataSource();
  // Mount Board only after the local handshake so its routes and controls use
  // the capabilities this particular runtime granted.
  return source.capabilities.requiresConnection ? (
    <LocalTraceConnection>
      <ConnectionRecovery>
        <Board />
      </ConnectionRecovery>
    </LocalTraceConnection>
  ) : (
    <Board />
  );
}

export function App({
  source = defaultTraceDataSource,
}: {
  source?: TraceDataSource;
}) {
  return (
    <QueryClientProvider client={queryClient}>
      <TraceDataSourceProvider source={source}>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </TraceDataSourceProvider>
    </QueryClientProvider>
  );
}
