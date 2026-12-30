import { vi } from "vitest";
import type { TaskSummary, TaskTimeline } from "@trace/core";

export const ORIGIN = "https://sync.test";

const tokenTotals = {
  inputTokens: 0,
  outputTokens: 0,
  cacheCreationInputTokens: 0,
  cacheReadInputTokens: 0,
  totalTokens: 0,
};

export function cloudTask(
  title: string,
  overrides: Partial<TaskSummary> = {},
): TaskSummary {
  const slug = title.toLowerCase().replaceAll(" ", "-");
  return {
    id: `id-${slug}`,
    slug,
    title,
    projectId: "project",
    projectSlug: "web",
    projectRoot: "",
    createdAt: "2026-12-01T00:00:00.000Z",
    lastActivityAt: "2026-12-01T00:00:00.000Z",
    archivedAt: null,
    pinnedAt: null,
    tokenTotals,
    agentTools: [],
    hasDocs: true,
    ...overrides,
  };
}

/**
 * The sync server as a browser sees it: one cookie, and whatever the account
 * behind it owns. Tests change its fields to sign in, switch or go offline.
 */
export class FakeSyncServer {
  account: "ada" | "bob" | null = "ada";
  open = true;
  failure: "offline" | "broken" | null = null;
  tasks: Record<string, TaskSummary[]> = {
    ada: [cloudTask("Ada task")],
    bob: [cloudTask("Bob task")],
  };
  apps = [
    {
      id: "app-1",
      name: "Claude",
      connectedAt: "2026-12-01T00:00:00.000Z",
      lastUsedAt: null as string | null,
      scopes: ["tasks:read", "tasks:write"],
    },
  ];
  usageCounted = true;
  /** Laid over every task's timeline. */
  timeline: Partial<TaskTimeline> = {};
  /** Off for a server that doesn't say whose answer it is. */
  namesAccount = true;
  /** Paths whose answers wait until released. */
  readonly held = new Map<string, Promise<void>>();

  readonly fetch = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = new URL(String(input));
      const account = this.account;
      const answer = this.#answer(url, init, account).then((response) => {
        if (this.namesAccount && account && response.ok) {
          response.headers.set("X-Eqnx-Account", account);
        }
        return response;
      });
      const held = this.held.get(url.pathname);
      if (held) {
        await Promise.race([
          held,
          new Promise((_, reject) =>
            init?.signal?.addEventListener("abort", () =>
              reject(new DOMException("Aborted", "AbortError")),
            ),
          ),
        ]);
      }
      return answer;
    },
  );

  hold(path: string): () => void {
    let resolve = () => {};
    this.held.set(path, new Promise<void>((done) => (resolve = done)));
    return () => {
      this.held.delete(path);
      resolve();
    };
  }

  calls(path: string): number {
    return this.fetch.mock.calls.filter(
      ([input]) => new URL(String(input)).pathname === path,
    ).length;
  }

  async #answer(
    { pathname, searchParams }: URL,
    init: RequestInit | undefined,
    account: "ada" | "bob" | null,
  ): Promise<Response> {
    if (this.failure === "offline") throw new TypeError("Failed to fetch");
    if (this.failure === "broken") return new Response("", { status: 500 });
    const meant = new Headers(init?.headers).get("X-Eqnx-Account");
    if (init?.method === "POST" && account && meant && meant !== account) {
      return Response.json(
        { error: "Another account", code: "account_changed" },
        { status: 409 },
      );
    }
    if (pathname === "/api/auth/sign-out") {
      this.account = null;
      return Response.json({ success: true });
    }
    if (!account) return Response.json({ error: "Sign in" }, { status: 401 });
    if (!this.open) {
      return Response.json(
        { error: "Not open yet", code: "not_open" },
        { status: 403 },
      );
    }
    if (pathname === "/api/me") {
      return Response.json({
        user: {
          id: account,
          name: account === "ada" ? "Ada" : "Bob",
          email: `${account}@example.com`,
          image: null,
          usageCounted: this.usageCounted,
        },
      });
    }
    if (pathname === "/api/me/usage" && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as { counted: boolean };
      this.usageCounted = body.counted;
      return new Response(null, { status: 204 });
    }
    if (pathname === "/api/me/delete" && init?.method === "POST") {
      this.tasks[account] = [];
      this.account = null;
      return new Response(null, { status: 204 });
    }
    const tasks = this.tasks[account] ?? [];
    if (pathname === "/api/tasks") return Response.json(tasks);
    if (pathname === "/api/connected-apps") {
      return Response.json({ apps: this.apps });
    }
    if (/^\/api\/connected-apps\/.+\/disconnect$/.test(pathname)) {
      const id = pathname.split("/")[3];
      this.apps = this.apps.filter((app) => app.id !== id);
      return new Response(null, { status: 204 });
    }
    const [, slug, action] =
      /^\/api\/tasks\/([^/]+)\/(.+)$/.exec(pathname) ?? [];
    const task = tasks.find((item) => item.slug === slug);
    if (!task) return new Response("", { status: 404 });
    if (action === "timeline") {
      const timeline: TaskTimeline = {
        task,
        items: [
          {
            type: "doc",
            createdAt: task.createdAt,
            doc: {
              taskId: task.id,
              path: "plan.md",
              createdAt: task.createdAt,
            },
            sizeBytes: 12,
            modifiedAt: task.createdAt,
          },
        ],
        tokenTotals,
        lastActivityAt: task.lastActivityAt,
        ...this.timeline,
      };
      return Response.json(timeline);
    }
    if (action === "docs" && searchParams.get("path") === "plan.md") {
      return new Response(`<h1>Plan of ${account}</h1>`, {
        headers: { "content-type": "text/html" },
      });
    }
    if (init?.method === "POST" && (action === "pin" || action === "unpin")) {
      task.pinnedAt = action === "pin" ? "2026-12-02T00:00:00.000Z" : null;
      return Response.json(task);
    }
    if (
      init?.method === "POST" &&
      (action === "archive" || action === "unarchive")
    ) {
      task.archivedAt =
        action === "archive" ? "2026-12-02T00:00:00.000Z" : null;
      return Response.json(task);
    }
    return new Response("", { status: 404 });
  }
}
