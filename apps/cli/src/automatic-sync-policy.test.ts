import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventEmitter } from "node:events";
import {
  openTraceStore,
  resolveTaskDocsDir,
  updateConfigFile,
} from "@trace/core";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  taskAddDocOperation,
  taskCaptureOperation,
  taskCreateOperation,
  taskUpdateDocOperation,
  taskUpdateOperation,
} from "./commands/task-operations.ts";
import {
  skillReEnterOperation,
  skillWorkOnTaskOperation,
} from "./commands/skill-operations.ts";
import { stateReflectOperation } from "./commands/state-operations.ts";
import { createSyncHooks, startTraceServe } from "./serve.ts";
import { requestAutomaticSync, runSyncCommand } from "./commands/sync.ts";
import {
  AUTOMATIC_SYNC_QUIET_MS,
  resolveAutomaticSyncStatePath,
  updateAutomaticSyncState,
} from "./commands/automatic-sync-policy.ts";
import type { Env, Store } from "./commands/seam.ts";

/**
 * Every implicit sync trigger, driven through its *production* wiring — none of
 * these rows inject a sync seam, so a trigger site that stopped routing through
 * `requestAutomaticSync` would fail here. The only thing stubbed is the process
 * spawn itself, which stands in for "EQNX decided to synchronize task data".
 */
const spawnMock = vi.hoisted(() =>
  vi.fn(() => ({ on: vi.fn(), unref: vi.fn() })),
);
vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  spawn: spawnMock,
}));

afterEach(() => {
  spawnMock.mockClear();
});

type TriggerContext = { env: Env; cwd: string; stdin: string };

type Trigger = {
  name: string;
  fire: (ctx: TriggerContext) => void | Promise<void>;
};

const TRIGGERS: Trigger[] = [
  {
    name: "task mutation (task capture)",
    fire: (ctx) => {
      const docPath = join(ctx.cwd, "captured.md");
      writeFileSync(docPath, "# Captured\n");
      expect(
        taskCaptureOperation(["Captured task", "--doc", docPath], ctx).exitCode,
      ).toBe(0);
    },
  },
  {
    name: "task mutation (task add-doc)",
    fire: (ctx) => {
      const slug = taskCreateOperation(["Doc task"], ctx).stdout.trim();
      forgetPreviousSyncRequest(ctx);
      spawnMock.mockClear();
      const docPath = join(ctx.cwd, "notes.md");
      writeFileSync(docPath, "# Notes\n");
      expect(taskAddDocOperation([slug, docPath], ctx).exitCode).toBe(0);
    },
  },
  {
    name: "task mutation (task update-doc)",
    fire: (ctx) => {
      const slug = taskCreateOperation(["Doc task"], ctx).stdout.trim();
      const docPath = join(ctx.cwd, "notes.md");
      writeFileSync(docPath, "# Notes\n");
      taskAddDocOperation([slug, docPath], ctx);
      forgetPreviousSyncRequest(ctx);
      spawnMock.mockClear();
      expect(
        taskUpdateDocOperation([slug, docPath, "--title", "Notes"], ctx).exitCode,
      ).toBe(0);
    },
  },
  ...(
    [
      ["task create", (ctx) => taskCreateOperation(["New task"], ctx)],
      [
        "task update",
        (ctx, slug) =>
          taskUpdateOperation([slug, "--description", "Clearer"], ctx),
      ],
      ["skill re-enter", (ctx, slug) => skillReEnterOperation([slug], ctx)],
      ["state reflect", (ctx, slug) => stateReflectOperation([slug], ctx)],
    ] as [
      string,
      (ctx: TriggerContext, slug: string) => { exitCode: number },
    ][]
  ).map(([name, run]) => ({
    name,
    fire: (ctx: TriggerContext) => {
      const slug = taskCreateOperation(["A task"], ctx).stdout.trim();
      const docs = resolveTaskDocsDir(join(ctx.cwd, "trace.sqlite"), slug);
      mkdirSync(docs, { recursive: true });
      writeFileSync(join(docs, "state.md"), "# A task\n\n## Next step\n\nGo.\n");
      spawnMock.mockClear();
      expect(run(ctx, slug)).toMatchObject({ exitCode: 0 });
    },
  })),
  {
    name: "task binding (skill work-on-task)",
    fire: (ctx) => {
      const result = skillWorkOnTaskOperation(
        [
          "Bound task",
          "--id",
          "codex-session-policy",
          "--transcript",
          join(ctx.cwd, "codex-session-policy.jsonl"),
          "--tool",
          "codex",
        ],
        ctx,
      );
      expect(result.exitCode).toBe(0);
    },
  },
  {
    name: "board startup",
    fire: async (ctx) => {
      const running = await startTraceServe(ctx.env, { server: fakeServer() });
      await running.close();
    },
  },
  {
    name: "board focus (POST /api/sync)",
    fire: (ctx) => {
      createSyncHooks(() => requestAutomaticSync(ctx.env)).requestSync();
    },
  },
  {
    name: "board mutation debounce",
    fire: (ctx) => {
      vi.useFakeTimers();
      try {
        createSyncHooks(() => requestAutomaticSync(ctx.env)).onMutation();
        vi.runOnlyPendingTimers();
      } finally {
        vi.useRealTimers();
      }
    },
  },
  {
    name: "periodic board timer",
    fire: async (ctx) => {
      vi.useFakeTimers();
      try {
        const running = await startTraceServe(ctx.env, { server: fakeServer() });
        spawnMock.mockClear();
        vi.advanceTimersByTime(5 * 60_000);
        await running.close();
      } finally {
        vi.useRealTimers();
      }
    },
  },
];

describe("the AutoSync policy governs every implicit sync trigger", () => {
  for (const trigger of TRIGGERS) {
    test(`${trigger.name} syncs with auto-sync absent`, async () => {
      await withTriggerContext(undefined, (ctx) => trigger.fire(ctx));
      expect(spawnMock).toHaveBeenCalled();
    });

    test(`${trigger.name} syncs with auto-sync enabled`, async () => {
      await withTriggerContext(true, (ctx) => trigger.fire(ctx));
      expect(spawnMock).toHaveBeenCalled();
    });

    test(`${trigger.name} is silent with auto-sync disabled`, async () => {
      await withTriggerContext(false, (ctx) => trigger.fire(ctx));
      expect(spawnMock).not.toHaveBeenCalled();
    });
  }
});

describe("an automatic sync that would learn nothing never leaves the machine", () => {
  test("a clean machine that synced moments ago stays off the network", async () => {
    await withSyncedMachine((ctx) => {
      requestAutomaticSync(ctx.env);
      expect(spawnMock).not.toHaveBeenCalled();
    });
  });

  test("a clean machine whose last sync has gone stale syncs anyway, so another machine's pushes still arrive", async () => {
    await withSyncedMachine((ctx) => {
      backdateLastSync(ctx, AUTOMATIC_SYNC_QUIET_MS + 60_000);
      requestAutomaticSync(ctx.env);
      expect(spawnMock).toHaveBeenCalled();
    });
  });

  test("a local change since the last sync syncs immediately", async () => {
    await withSyncedMachine((ctx) => {
      expect(taskCreateOperation(["Later task"], ctx).exitCode).toBe(0);
      requestAutomaticSync(ctx.env);
      expect(spawnMock).toHaveBeenCalled();
    });
  });

  test("the board asking again inside the floor spawns a single sync", async () => {
    await withTriggerContext(true, (ctx) => {
      requestAutomaticSync(ctx.env, { reason: "board" });
      requestAutomaticSync(ctx.env, { reason: "board" });
      expect(spawnMock).toHaveBeenCalledOnce();
    });
  });

  test("a command that changed something never waits for the floor", async () => {
    await withTriggerContext(true, (ctx) => {
      requestAutomaticSync(ctx.env, { reason: "board" });
      requestAutomaticSync(ctx.env);
      expect(spawnMock).toHaveBeenCalledTimes(2);
    });
  });
});

describe("the end of a turn sends only what the turn changed", () => {
  const endTurn = (ctx: TriggerContext) =>
    requestAutomaticSync(ctx.env, { reason: "turn-end" });
  const withStore = <T>(ctx: TriggerContext, use: (store: Store) => T): T => {
    const store = openTraceStore(join(ctx.cwd, "trace.sqlite"));
    try {
      return use(store);
    } finally {
      store.close();
    }
  };

  test("nothing, and nothing later either", async () => {
    await withSyncedMachine((ctx) => {
      backdateLastSync(ctx, AUTOMATIC_SYNC_QUIET_MS + 60_000);
      endTurn(ctx);
      expect(spawnMock).not.toHaveBeenCalled();
    });
  });

  test("a session that only moved on is nothing", async () => {
    await withSyncedMachine((ctx) => {
      withStore(ctx, (store) =>
        store.registerSession({
          id: "talk",
          transcriptPath: "/tmp/talk.jsonl",
          tool: "claude",
        }),
      );
      endTurn(ctx);
      expect(spawnMock).not.toHaveBeenCalled();
    });
  });

  test("a doc written with any editor is sent", async () => {
    await withSyncedMachine((ctx) => {
      const { slug } = withStore(ctx, (store) => store.listTasks()[0]!);
      const docs = resolveTaskDocsDir(join(ctx.cwd, "trace.sqlite"), slug);
      mkdirSync(docs, { recursive: true });
      writeFileSync(join(docs, "plan.md"), "# Plan");
      endTurn(ctx);
      expect(spawnMock).toHaveBeenCalledOnce();
    });
  });

  test("a changed task is sent", async () => {
    await withSyncedMachine((ctx) => {
      withStore(ctx, (store) =>
        store.updateTaskTitle(store.listTasks()[0]!.id, "Renamed"),
      );
      endTurn(ctx);
      expect(spawnMock).toHaveBeenCalledOnce();
    });
  });
});

/**
 * Forget that a setup mutation already requested a sync. The rows above assert
 * that a trigger site still *routes through* the policy — how the policy paces
 * a burst is its own test below — so the floor must not swallow the trigger
 * actually under measurement.
 */
function forgetPreviousSyncRequest(ctx: TriggerContext): void {
  rmSync(resolveAutomaticSyncStatePath(join(ctx.cwd, "trace.sqlite")), {
    force: true,
  });
}

/** Age the recorded successful sync by `elapsedMs`, as the clock would. */
function backdateLastSync(ctx: TriggerContext, elapsedMs: number): void {
  updateAutomaticSyncState(join(ctx.cwd, "trace.sqlite"), {
    lastSyncedAt: new Date(Date.now() - elapsedMs).toISOString(),
  });
}

/**
 * A machine one successful sync in, with nothing changed since: the state a
 * burst of automatic triggers finds when it has nothing to say and nothing new
 * to hear.
 */
async function withSyncedMachine(
  run: (ctx: TriggerContext) => void | Promise<void>,
): Promise<void> {
  await withTriggerContext(true, async (ctx) => {
    expect(taskCreateOperation(["Synced task"], ctx).exitCode).toBe(0);
    const result = await runSyncCommand(ctx.env, { fetch: stubSyncServer() });
    expect(result.exitCode).toBe(0);
    spawnMock.mockClear();
    await run(ctx);
  });
}

/** A server that accepts everything and has nothing of its own to send back. */
function stubSyncServer(): typeof globalThis.fetch {
  return vi.fn<typeof globalThis.fetch>(async (input) => {
    const url = String(input);
    if (url.endsWith("/get-session")) return Response.json({ user: { id: "fixture-user" } });
    if (url.endsWith("/sync/docs"))
      return Response.json({ docs: [], cursor: "0", more: false });
    if (url.endsWith("/sync/push")) return Response.json({ accepted: 1 });
    return Response.json({ tasks: [], sessions: [] });
  });
}

/**
 * A logged-in machine with a configured sync server, so the only thing standing
 * between a trigger and a spawn is the AutoSync policy.
 */
async function withTriggerContext(
  autoSync: boolean | undefined,
  run: (ctx: TriggerContext) => void | Promise<void>,
): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "trace-auto-sync-"));
  try {
    mkdirSync(join(dir, ".git"));
    mkdirSync(join(dir, ".trace"));
    writeFileSync(
      join(dir, ".trace", "auth.json"),
      JSON.stringify({ accessToken: "secret" }),
    );
    const databasePath = join(dir, "trace.sqlite");
    if (autoSync !== undefined) updateConfigFile(databasePath, { autoSync });

    await run({
      env: {
        ...process.env,
        HOME: dir,
        TRACE_DB: databasePath,
        TRACE_SERVER_URL: "https://sync.test",
      },
      cwd: dir,
      stdin: "",
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A `node:http` Server stand-in: the unit env cannot bind sockets. */
function fakeServer(): Parameters<typeof startTraceServe>[1] extends {
  server?: infer S;
}
  ? S
  : never {
  const emitter = new EventEmitter();
  return Object.assign(emitter, {
    listen: (_port: number, _host: string, onListening: () => void) => {
      onListening();
      return emitter;
    },
    address: () => ({ port: 4317 }),
    close: (onClose?: (error?: Error) => void) => onClose?.(),
  }) as never;
}
