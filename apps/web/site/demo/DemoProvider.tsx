import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { traceQueryKey, type DocContents } from "../../src/lib/api.ts";
import {
  defaultTraceDataSource,
  TraceDataSourceProvider,
  type TraceDataSource,
} from "../../src/lib/trace-data-source.ts";
import { demoTask, findDemoTask } from "./task-store.ts";

const HTML = "text/html; charset=utf-8";

/** Answers the app's requests from the demo task. Nothing leaves the page. */
const demoSource: TraceDataSource = {
  key: "product-page",
  protocolVersion: defaultTraceDataSource.protocolVersion,
  connectAutomatically: false,
  capabilities: {
    requiresConnection: false,
    taskDetails: true,
    taskMutations: true,
    docEdits: true,
    taskExports: false,
    account: false,
    accountSignOut: false,
    sync: false,
    keyTransfer: false,
  },
  connect: () => Promise.reject(new Error("The demo has no connection")),
  async request(path, init) {
    const url = new URL(path, "https://demo.invalid");
    const [, slug, action] =
      /\/tasks\/([^/]+)\/(timeline|pin|unpin)$/.exec(url.pathname) ?? [];
    const task = slug && findDemoTask(decodeURIComponent(slug));
    if (task) {
      if (action !== "timeline") task.setPinned(action === "pin");
      const { timeline } = task.get();
      return Response.json(
        action === "timeline"
          ? timeline
          : { id: timeline.task.id, pinnedAt: timeline.task.pinnedAt },
      );
    }
    if (url.pathname.endsWith("/docs/checkbox")) {
      const { path, index, checked } = JSON.parse(String(init?.body)) as {
        path: string;
        index: number;
        checked: boolean;
      };
      demoTask.toggleCheckbox(path, index, checked);
      return Response.json({ ok: true });
    }
    // The section showing the doc keeps where it now lives.
    if (url.pathname.endsWith("/docs/move"))
      return Response.json(JSON.parse(String(init?.body)));
    if (url.pathname.endsWith("/docs")) {
      const html = demoTask.get().docs[url.searchParams.get("path") ?? ""];
      return html === undefined
        ? new Response("Not found", { status: 404 })
        : new Response(html, { headers: { "content-type": HTML } });
    }
    return new Response("Not part of the demo", { status: 404 });
  },
};

const docKey = (path: string) =>
  traceQueryKey(
    demoSource,
    "doc-contents",
    demoTask.get().timeline.task.slug,
    path,
  );

function seedDocs(client: QueryClient) {
  for (const [path, body] of Object.entries(demoTask.get().docs))
    client.setQueryData<DocContents>(docKey(path), { contentType: HTML, body });
}

/** What the app's components need around them, fed by the demo task. */
export function DemoProvider({ children }: { children: ReactNode }) {
  const [client] = useState(() => {
    const created = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity, retry: false } },
    });
    seedDocs(created);
    return created;
  });

  useEffect(() => demoTask.subscribe(() => seedDocs(client)), [client]);

  return (
    <QueryClientProvider client={client}>
      <TraceDataSourceProvider source={demoSource}>
        <MemoryRouter>{children}</MemoryRouter>
      </TraceDataSourceProvider>
    </QueryClientProvider>
  );
}
