import {
  compareSyncRows,
  mergeSyncTaskRows,
  SYNC_DOC_MAX_BYTES,
  SYNC_REQUEST_MAX_BYTES,
  syncDocMediaType,
  syncDocPathProblem,
  type SyncDoc,
  type SyncDocAuthor,
  type SyncDocWrite,
  type SyncDocWriteResult,
  type SyncPayload,
  type SyncTaskRow,
} from "@trace/core";

/** A stored doc: `conflictedAt` is set by refusing a machine's write and
 * cleared by the next one accepted. */
type StoredDoc = SyncDoc & { seq: number; conflictedAt: string | null };

/** `value` without the fields only the server keeps or reads. */
function without<T extends object, K extends keyof T>(
  value: T,
  ...keys: K[]
): Omit<T, K> {
  const copy = { ...value };
  for (const key of keys) delete copy[key];
  return copy;
}

const sent = (doc: StoredDoc): SyncDoc => without(doc, "seq", "conflictedAt");

/**
 * Test-only. Not reachable from `trace.ts`, so it is never bundled.
 *
 * A faithful in-process stand-in for the sync server: one user, tasks merged
 * field by field, and docs with a revision each. It is bearer-gated so the
 * exercised path also proves the CLI sends its token. Routed into the real
 * `eqnx sync` command through an injected fetch, so every "machine" drives the
 * genuine sync engine, transport and files end to end.
 */
export class FakeSyncServer {
  readonly #token: string;
  readonly #tasks = new Map<string, SyncTaskRow & { seq: number }>();
  readonly #sessions = new Map<
    string,
    SyncPayload["sessions"][number] & { seq: number }
  >();
  readonly #docs = new Map<string, StoredDoc>();
  #seq = 0;
  /** How many docs one page carries. */
  pageSize = 50;
  /** While true every request fails the way it does with no network. */
  offline = false;
  /** While true the account is signed in but not let in. */
  closed = false;
  /** Drop the answer to the next doc write after applying it. */
  loseNextAnswer = false;
  /** Every request received, as `METHOD /path`. */
  readonly requests: string[] = [];

  constructor(token: string) {
    this.#token = token;
  }

  get fetch(): typeof globalThis.fetch {
    return ((input: string | URL | Request, init?: RequestInit) =>
      this.#handle(String(input), init)) as typeof globalThis.fetch;
  }

  /** Everything the server is holding, as one string. */
  get stored(): string {
    return JSON.stringify([
      [...this.#tasks.values()],
      [...this.#sessions.values()],
      [...this.#docs.values()],
    ]);
  }

  tasks(): SyncTaskRow[] {
    return [...this.#tasks.values()];
  }

  doc(taskId: string, path: string): StoredDoc | undefined {
    return this.#docs.get(`${taskId}/${path}`);
  }

  /** Every live doc's path, for one task. */
  paths(taskId: string): string[] {
    return [...this.#docs.values()]
      .filter((doc) => doc.taskId === taskId && !doc.removed)
      .map((doc) => doc.path)
      .sort();
  }

  /** Put a task in the account from outside any machine, as chat does. */
  addTask(row: Partial<SyncTaskRow> & { id: string; title: string }): void {
    const now = new Date().toISOString();
    this.#pushRows({
      tasks: [
        {
          slug: row.id,
          createdAt: now,
          projectRoot: null,
          archivedAt: null,
          description: null,
          updatedAt: now,
          machineId: "chat",
          ...row,
        },
      ],
      sessions: [],
    });
  }

  /** Write a doc from outside any machine, on top of its current revision. */
  write(
    author: SyncDocAuthor,
    doc: Pick<SyncDocWrite, "taskId" | "path"> & Partial<SyncDocWrite>,
  ): SyncDocWriteResult {
    const current = this.doc(doc.taskId, doc.path);
    return this.#writeDoc(
      {
        title: current?.title ?? null,
        description: current?.description ?? null,
        mediaType: syncDocMediaType(doc.path, true),
        encoding: "utf8",
        content: "",
        removed: false,
        baseRevision: current?.revision ?? null,
        ...doc,
      },
      author,
    );
  }

  /** Store a doc as is, with none of the checks: a server gone wrong. */
  plant(doc: Pick<SyncDoc, "taskId" | "path" | "content">): void {
    this.#docs.set(`${doc.taskId}/${doc.path}`, {
      title: null,
      description: null,
      mediaType: "text/markdown",
      encoding: "utf8",
      revision: 1,
      removed: false,
      changedBy: { kind: "chat", label: "Claude" },
      updatedAt: new Date().toISOString(),
      modifiedAt: new Date().toISOString(),
      conflictedAt: null,
      ...doc,
      seq: (this.#seq += 1),
    });
  }

  async #handle(url: string, init?: RequestInit): Promise<Response> {
    const { pathname, searchParams } = new URL(url);
    const method = (init?.method ?? "GET").toUpperCase();
    this.requests.push(`${method} ${pathname}`);
    init?.signal?.throwIfAborted();
    if (this.offline) throw new TypeError("fetch failed");
    if (
      new Headers(init?.headers).get("authorization") !== `Bearer ${this.#token}`
    ) {
      return Response.json({ error: "Not signed in" }, { status: 401 });
    }
    if (this.closed) {
      return Response.json(
        { error: "This account is not open yet", code: "not_open" },
        { status: 403 },
      );
    }
    const raw = String(init?.body ?? "");
    if (Buffer.byteLength(raw) > SYNC_REQUEST_MAX_BYTES) {
      return Response.json({ error: "Request too large" }, { status: 413 });
    }
    const since = Number(searchParams.get("since") ?? 0);

    if (pathname === "/api/sync/push" && method === "POST") {
      return Response.json({
        accepted: this.#pushRows(JSON.parse(raw) as SyncPayload),
      });
    }
    if (pathname === "/api/sync/pull") {
      const newer = <T extends { seq: number }>(rows: Iterable<T>) =>
        [...rows]
          .filter((row) => row.seq > since)
          .map((row) => without(row, "seq"));
      return Response.json({
        tasks: newer(this.#tasks.values()),
        sessions: newer(this.#sessions.values()),
        cursor: String(this.#seq),
      });
    }
    if (pathname === "/api/sync/docs" && method === "POST") {
      const { writes, deviceName } = JSON.parse(raw) as {
        writes: SyncDocWrite[];
        deviceName?: string;
      };
      const results = writes.map((write) => {
        const result = this.#writeDoc(write, {
          kind: "machine",
          label: deviceName ?? "EQNX CLI",
        });
        const stored = this.doc(write.taskId, write.path);
        if (stored && result.status === "conflict") {
          stored.conflictedAt ??= new Date().toISOString();
        }
        if (stored && result.status === "saved") stored.conflictedAt = null;
        return result;
      });
      if (this.loseNextAnswer) {
        this.loseNextAnswer = false;
        throw new TypeError("fetch failed");
      }
      return Response.json({ results });
    }
    if (pathname === "/api/sync/docs") {
      const newer = [...this.#docs.values()]
        .filter((doc) => doc.seq > since)
        .sort((left, right) => left.seq - right.seq);
      const page = newer.slice(0, this.pageSize);
      return Response.json({
        docs: page.map(sent),
        cursor: String(page.at(-1)?.seq ?? since),
        more: newer.length > page.length,
      });
    }
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  #pushRows(payload: SyncPayload): number {
    let accepted = 0;
    for (const row of payload.tasks) {
      const stored = this.#tasks.get(row.id);
      const before = stored ? without(stored, "seq") : row;
      const merged = mergeSyncTaskRows(before, row);
      if (stored && JSON.stringify(merged) === JSON.stringify(before)) continue;
      this.#tasks.set(row.id, { ...merged, seq: (this.#seq += 1) });
      accepted += 1;
    }
    for (const row of payload.sessions) {
      const stored = this.#sessions.get(row.id);
      if (stored && compareSyncRows(row, stored) <= 0) continue;
      this.#sessions.set(row.id, { ...row, seq: (this.#seq += 1) });
      accepted += 1;
    }
    return accepted;
  }

  #writeDoc(write: SyncDocWrite, author: SyncDocAuthor): SyncDocWriteResult {
    const { taskId, path } = write;
    const reject = (
      reason: Extract<SyncDocWriteResult, { status: "rejected" }>["reason"],
      message: string,
    ): SyncDocWriteResult => ({
      taskId,
      path,
      status: "rejected",
      reason,
      message,
    });
    if (syncDocPathProblem(path)) {
      return reject("invalid-path", "That path is not allowed");
    }
    if (!this.#tasks.has(taskId)) return reject("unknown-task", "No such task");
    if (
      Buffer.from(write.content, write.encoding).length > SYNC_DOC_MAX_BYTES
    ) {
      return reject("too-large", "A doc can be at most 1 MiB");
    }
    if (write.encoding === "utf8" && write.content.includes("\0")) {
      return reject("invalid-content", "Text cannot contain a NUL");
    }

    const key = `${taskId}/${path}`;
    const current = this.#docs.get(key);
    if (
      current &&
      current.removed === write.removed &&
      current.content === write.content &&
      current.encoding === write.encoding &&
      current.title === write.title &&
      current.description === write.description
    ) {
      return { taskId, path, status: "saved", revision: current.revision };
    }
    const onTop =
      write.baseRevision === (current?.revision ?? null) ||
      (current?.removed === true && write.baseRevision === null);
    if (current && !onTop) {
      return { taskId, path, status: "conflict", current: sent(current) };
    }
    const doc = without(write, "baseRevision");
    // A base naming a doc this server never had starts it at revision 1.
    const revision = (current?.revision ?? 0) + 1;
    const now = new Date().toISOString();
    this.#docs.set(key, {
      ...doc,
      content: write.removed ? "" : write.content,
      revision,
      changedBy: author,
      updatedAt: now,
      modifiedAt:
        write.modifiedAt && write.modifiedAt < now ? write.modifiedAt : now,
      conflictedAt: current?.conflictedAt ?? null,
      seq: (this.#seq += 1),
    });
    return { taskId, path, status: "saved", revision };
  }
}

/**
 * The hosted account half of the same server: RFC 8628 device authorization,
 * a token endpoint that stays pending until {@link FakeCloud.approve}, and the
 * account's session identity.
 *
 * Composed with {@link FakeSyncServer} rather than folded into it, because the
 * sync half is bearer-gated on a token this half is what issues.
 */
export class FakeCloud {
  readonly url = "https://cloud.test";
  /** The sync half, for reading and writing the account from outside. */
  readonly sync: FakeSyncServer;
  readonly #token: string;
  readonly #user: { id: string; name?: string; email?: string };
  #approved = false;

  constructor(options: {
    token: string;
    user: { id: string; name?: string; email?: string };
  }) {
    this.#token = options.token;
    this.#user = options.user;
    this.sync = new FakeSyncServer(options.token);
  }

  approve(): void {
    this.#approved = true;
  }

  /** Everything the sync half is holding — see {@link FakeSyncServer.stored}. */
  get stored(): string {
    return this.sync.stored;
  }

  get fetch(): typeof globalThis.fetch {
    return ((input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const { pathname } = new URL(url);
      if (pathname === "/api/auth/device/code") {
        return Promise.resolve(
          Response.json({
            device_code: "device-code",
            user_code: "ABCD-EFGH",
            verification_uri: `${this.url}/device`,
            verification_uri_complete: `${this.url}/device?user_code=ABCD-EFGH`,
            interval: 0,
            expires_in: 3_600,
          }),
        );
      }
      if (pathname === "/api/auth/device/token") {
        return Promise.resolve(
          this.#approved
            ? Response.json({ access_token: this.#token })
            : Response.json({ error: "authorization_pending" }, { status: 400 }),
        );
      }
      if (pathname === "/api/auth/get-session") {
        return Promise.resolve(Response.json({ user: this.#user }));
      }
      return this.sync.fetch(input, init);
    }) as typeof globalThis.fetch;
  }
}
