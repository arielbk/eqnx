import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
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
import { useDesktopRail } from "./lib/use-desktop-rail.ts";
import { TaskRail } from "./components/TaskRail.tsx";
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

  // Share one polling query between the rail, the directory and the landing route.
  const tasksQuery = useTasks();
  const tasks = tasksQuery.data ?? [];
  const current =
    taskDetails && taskRef
      ? tasks.find((task) => task.slug === taskRef || task.id === taskRef)
      : undefined;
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
    <div className="flex min-h-dvh">
      {desktop && <TaskRail tasks={tasks} current={current} />}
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
              <Route path="/task/:id" element={<TaskPage />} />
              <Route path="/task/:id/docs/*" element={<TaskPage />} />
            </>
          ) : null}
          <Route path="*" element={<Navigate to="/tasks" replace />} />
        </Routes>
      </div>
    </div>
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
