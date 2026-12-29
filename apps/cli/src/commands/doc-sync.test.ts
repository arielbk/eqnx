import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  computeStateFreshness,
  openTraceStore,
  resolveTaskDocsDir,
  type SyncDocWrite,
} from "@trace/core";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { deviceName } from "../device-name.ts";
import { FakeCloud } from "../fake-sync-server.ts";
import {
  machine,
  signInDirectly,
  type Machine,
} from "../second-machine-fixtures.ts";
import { taskRemoveDocOperation } from "./remove-doc.ts";
import type { Store } from "./seam.ts";
import { pullQuietly, runSyncCommand } from "./sync.ts";

const POINTER = '{"eqnxDocPointer":1,"repoPath":"docs/plan.md"}\n';
const CHAT = { kind: "chat", label: "Claude" } as const;

let root: string;
let cloud: FakeCloud;
let laptop: Device;
let desktop: Device;
let taskId: string;

/** One machine as a person sees it: a docs folder, and `eqnx sync`. */
class Device {
  readonly machine: Machine;
  constructor(machine: Machine) {
    this.machine = machine;
    signInDirectly(machine, "token");
  }

  async sync() {
    return runSyncCommand(this.machine.env, { fetch: cloud.fetch });
  }

  store<T>(use: (store: Store) => T): T {
    const store = openTraceStore(this.machine.db);
    try {
      return use(store);
    } finally {
      store.close();
    }
  }

  get docs(): string {
    return resolveTaskDocsDir(
      this.machine.db,
      this.store((store) => store.getTask(taskId)!.slug),
    );
  }

  path(name: string): string {
    return join(this.docs, name);
  }

  write(name: string, content: string | Buffer): void {
    mkdirSync(dirname(this.path(name)), { recursive: true });
    writeFileSync(this.path(name), content);
  }

  read(name: string): string {
    return readFileSync(this.path(name), "utf8");
  }

  has(name: string): boolean {
    return existsSync(this.path(name));
  }

  remove(name: string): void {
    rmSync(this.path(name));
  }

  removeDoc(...args: string[]) {
    return taskRemoveDocOperation([taskId, ...args], {
      env: this.machine.env,
      cwd: root,
      stdin: "",
      triggerSync: () => {},
    });
  }

  files(): string[] {
    return readdirSync(this.docs, { recursive: true }).map(String).sort();
  }

  listed(): string[] {
    return this.store((store) =>
      store
        .listDocsForTask(taskId)
        .map((doc) => doc.path.slice(this.docs.length + 1))
        .sort(),
    );
  }

  label(name: string, labels: { title?: string; description?: string }): void {
    this.store((store) => store.updateTaskDoc(taskId, this.path(name), labels));
  }

  labels(name: string) {
    const doc = this.store((store) =>
      store.listDocsForTask(taskId).find((doc) => doc.path === this.path(name)),
    );
    return { title: doc?.title, description: doc?.description };
  }

  conflicts() {
    return this.store((store) => store.listDocConflicts(taskId));
  }
}

function chat(
  path: string,
  write: string | Partial<SyncDocWrite>,
): ReturnType<FakeCloud["sync"]["write"]> {
  return cloud.sync.write(CHAT, {
    taskId,
    path,
    ...(typeof write === "string" ? { content: write } : write),
  });
}

const inCloud = (path: string) => cloud.sync.doc(taskId, path);

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "eqnx-doc-sync-"));
  cloud = new FakeCloud({
    token: "token",
    user: { id: "user", name: "Ada", email: "ada@example.test" },
  });
  laptop = new Device(machine(root, "laptop", cloud.url));
  desktop = new Device(machine(root, "desktop", cloud.url));
  taskId = laptop.store((store) => store.createTask("Checkout").id);
  laptop.write("spec.md", "# Spec\n\nv1\n");
  expect(await laptop.sync()).toMatchObject({ exitCode: 0 });
  expect(await desktop.sync()).toMatchObject({ exitCode: 0 });
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("ordinary edits", () => {
  test("a doc travels between machines and chat, each building on the last", async () => {
    expect(desktop.read("spec.md")).toBe("# Spec\n\nv1\n");

    desktop.write("spec.md", "v2");
    await desktop.sync();
    chat("spec.md", "v3");
    await laptop.sync();
    expect(laptop.read("spec.md")).toBe("v3");
    laptop.write("spec.md", "v4");
    await laptop.sync();
    await desktop.sync();

    expect(desktop.read("spec.md")).toBe("v4");
    expect(inCloud("spec.md")).toMatchObject({ revision: 4, content: "v4" });
    expect(laptop.files()).toEqual(["spec.md"]);
  });

  test("nested, binary and oddly named docs arrive byte for byte", async () => {
    const image = Buffer.from([0x89, 0x50, 0, 0xff, 0xfe]);
    const marked = Buffer.from("\ufeffwith a byte order mark\r\n");
    laptop.write("shots/one.png", image);
    laptop.write("notes/ünïcode name.txt", marked);
    expect(await laptop.sync()).toMatchObject({ exitCode: 0 });
    await desktop.sync();

    expect(readFileSync(desktop.path("shots/one.png"))).toEqual(image);
    expect(readFileSync(desktop.path("notes/ünïcode name.txt"))).toEqual(marked);
    expect(inCloud("shots/one.png")).toMatchObject({
      encoding: "base64",
      mediaType: "image/png",
    });
  });

  test("a sync that finds nothing new sends no docs", async () => {
    cloud.sync.requests.length = 0;
    await laptop.sync();
    await desktop.sync();
    expect(cloud.sync.requests).not.toContain("POST /api/sync/docs");
  });

  test("the first pull reads every page", async () => {
    for (let index = 0; index < 7; index += 1) chat(`doc-${index}.md`, "text");
    cloud.sync.pageSize = 2;
    await desktop.sync();
    expect(desktop.files()).toHaveLength(8);
  });

  test("a task started in chat arrives with its docs", async () => {
    cloud.sync.addTask({ id: "chat-task", title: "Started in chat" });
    cloud.sync.write(CHAT, {
      taskId: "chat-task",
      path: "idea.md",
      content: "An idea",
    });
    await laptop.sync();
    const docs = resolveTaskDocsDir(laptop.machine.db, "chat-task");
    expect(readFileSync(join(docs, "idea.md"), "utf8")).toBe("An idea");
  });

  test("a pointer to a doc in the repo syncs as the file it is", async () => {
    const pointer = '{"repoPath":"docs/spec.md"}\n';
    laptop.write("api.md.eqnx-pointer.json", pointer);
    await laptop.sync();
    await desktop.sync();
    expect(desktop.read("api.md.eqnx-pointer.json")).toBe(pointer);
  });

  test("each write names this computer, and never the machine id", async () => {
    const author = inCloud("spec.md")!.changedBy;
    expect(author.kind).toBe("machine");
    expect(author.label).toBe(deviceName());
    const id = laptop.store((store) => store.syncSnapshot().tasks[0]!.machineId);
    expect(author.label).not.toContain(id);
  });
});

describe("file dates", () => {
  const then = new Date("2026-01-02T03:04:05.000Z");

  test("a pulled doc keeps the date it was written, not the date it arrived", async () => {
    laptop.write("old.md", "written long ago");
    utimesSync(laptop.path("old.md"), then, then);
    await laptop.sync();
    await desktop.sync();
    expect(inCloud("old.md")!.modifiedAt).toBe(then.toISOString());
    expect(statSync(desktop.path("old.md")).mtime).toEqual(then);
  });

  test("a new date alone is neither an edit nor a conflict", async () => {
    utimesSync(laptop.path("spec.md"), then, then);
    cloud.sync.requests.length = 0;
    await laptop.sync();
    expect(cloud.sync.requests).not.toContain("POST /api/sync/docs");

    chat("spec.md", "from chat");
    utimesSync(laptop.path("spec.md"), then, then);
    await laptop.sync();
    expect(laptop.files()).toEqual(["spec.md"]);
    expect(laptop.read("spec.md")).toBe("from chat");
  });
});

describe("titles and descriptions", () => {
  test("changes to different labels on two machines both survive", async () => {
    laptop.label("spec.md", { title: "The spec" });
    desktop.label("spec.md", { description: "What to build" });
    await laptop.sync();
    await desktop.sync();
    await laptop.sync();
    const both = { title: "The spec", description: "What to build" };
    expect(laptop.labels("spec.md")).toEqual(both);
    expect(desktop.labels("spec.md")).toEqual(both);
    expect(laptop.files()).toEqual(["spec.md"]);
  });

  test("a label cleared elsewhere is cleared here", async () => {
    laptop.label("spec.md", { title: "The spec" });
    await laptop.sync();
    await desktop.sync();
    desktop.label("spec.md", { title: "" });
    await desktop.sync();
    await laptop.sync();
    expect(laptop.labels("spec.md").title).toBeUndefined();
  });
});

describe("conflicts", () => {
  const COPY = "spec.eqnx-cloud-conflict.md";

  async function conflict(): Promise<void> {
    laptop.write("spec.md", "from the laptop");
    chat("spec.md", "from chat");
    await laptop.sync();
  }

  test("both versions are kept, the local one in place", async () => {
    laptop.write("spec.md", "from the laptop");
    chat("spec.md", "from chat");
    const result = await laptop.sync();

    expect(laptop.read("spec.md")).toBe("from the laptop");
    expect(laptop.read(COPY)).toBe("from chat");
    expect(inCloud("spec.md")!.content).toBe("from chat");
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("checkout/spec.md");
    expect(result.stdout).toContain(COPY);
  });

  test("the conflict file is never listed or sent, and the doc stops syncing", async () => {
    await conflict();
    laptop.write("spec.md", "edited again");
    laptop.write("other.md", "still syncs");
    await laptop.sync();

    expect(laptop.listed()).toEqual(["other.md", "spec.md"]);
    expect(cloud.sync.paths(taskId)).toEqual(["other.md", "spec.md"]);
    expect(inCloud("spec.md")).toMatchObject({ revision: 2 });
    expect(laptop.conflicts()).toEqual([
      {
        path: laptop.path("spec.md"),
        conflictPath: laptop.path(COPY),
        removedInCloud: false,
      },
    ]);
  });

  test("the server is told, so it can show the conflict elsewhere", async () => {
    await conflict();
    expect(inCloud("spec.md")!.conflictedAt).not.toBeNull();
  });

  test("a conflict first met while only pulling is reported by the next sync", async () => {
    laptop.write("spec.md", "from the laptop");
    chat("spec.md", "from chat");
    await pullQuietly(laptop.machine.env, { fetch: cloud.fetch });
    expect(laptop.has(COPY)).toBe(true);
    expect(inCloud("spec.md")!.conflictedAt).toBeNull();

    await laptop.sync();
    expect(inCloud("spec.md")!.conflictedAt).not.toBeNull();
    expect(inCloud("spec.md")!.content).toBe("from chat");
  });

  test("deleting the conflict file saves the local version on top of the cloud's", async () => {
    await conflict();
    laptop.write("spec.md", "both combined");
    laptop.remove(COPY);
    expect(laptop.conflicts()).toEqual([]);
    await laptop.sync();
    await desktop.sync();

    expect(inCloud("spec.md")).toMatchObject({
      revision: 3,
      content: "both combined",
      conflictedAt: null,
    });
    expect(desktop.read("spec.md")).toBe("both combined");
    expect(desktop.files()).toEqual(["spec.md"]);
  });

  test("settling on the cloud's own text still tells the server it is settled", async () => {
    await conflict();
    laptop.write("spec.md", "from chat");
    laptop.remove(COPY);
    cloud.sync.requests.length = 0;
    await laptop.sync();

    expect(cloud.sync.requests).toContain("POST /api/sync/docs");
    expect(inCloud("spec.md")).toMatchObject({
      revision: 2,
      content: "from chat",
      conflictedAt: null,
    });
    // Once, not on every sync from here on.
    cloud.sync.requests.length = 0;
    await laptop.sync();
    expect(cloud.sync.requests).not.toContain("POST /api/sync/docs");
  });

  test("settling on the cloud's text after it moved on takes the newer text and clears the marker", async () => {
    await conflict();
    chat("spec.md", "chat went further");
    await laptop.sync();
    laptop.write("spec.md", "from chat");
    laptop.remove(COPY);
    await laptop.sync();
    expect(laptop.read("spec.md")).toBe("chat went further");
    expect(laptop.files()).toEqual(["spec.md"]);
    expect(inCloud("spec.md")!.conflictedAt).toBeNull();
  });

  test("a newer cloud version during a conflict is met as a new conflict, not overwritten", async () => {
    await conflict();
    chat("spec.md", "chat went further");
    await laptop.sync();
    expect(laptop.read(COPY)).toBe("from chat");

    laptop.write("spec.md", "both combined");
    laptop.remove(COPY);
    await laptop.sync();
    expect(laptop.read("spec.md")).toBe("both combined");
    expect(laptop.read(COPY)).toBe("chat went further");
    expect(inCloud("spec.md")!.content).toBe("chat went further");
  });

  test("a file that already has the conflict name is left alone", async () => {
    laptop.write(COPY, "mine, by coincidence");
    await conflict();
    expect(laptop.read(COPY)).toBe("mine, by coincidence");
    expect(laptop.read("spec.eqnx-cloud-conflict-2.md")).toBe("from chat");
  });

  test("the same edit made in two places is not a conflict", async () => {
    laptop.write("spec.md", "agreed");
    chat("spec.md", "agreed");
    await laptop.sync();
    expect(laptop.files()).toEqual(["spec.md"]);
  });

  test("two docs created under one name are both kept", async () => {
    laptop.write("plan.md", "laptop plan");
    desktop.write("plan.md", "desktop plan");
    await laptop.sync();
    await desktop.sync();
    expect(desktop.read("plan.md")).toBe("desktop plan");
    expect(desktop.read("plan.eqnx-cloud-conflict.md")).toBe("laptop plan");
  });

  test("a change that lands between the pull and the push is caught by the server", async () => {
    laptop.write("spec.md", "from the laptop");
    const fetch: typeof globalThis.fetch = async (input, init) => {
      if (String(input).endsWith("/api/sync/push")) chat("spec.md", "just now");
      return cloud.fetch(input, init);
    };
    await runSyncCommand(laptop.machine.env, { fetch });
    expect(laptop.read("spec.md")).toBe("from the laptop");
    expect(laptop.read(COPY)).toBe("just now");
    expect(inCloud("spec.md")!.content).toBe("just now");
  });
});

describe("removals", () => {
  test("a doc removed on one machine goes from the other", async () => {
    laptop.write("nested/old.md", "old");
    laptop.label("nested/old.md", { title: "Old" });
    await laptop.sync();
    await desktop.sync();
    laptop.remove("nested/old.md");
    await laptop.sync();
    await desktop.sync();
    expect(desktop.files()).toEqual(["spec.md"]);
    expect(desktop.listed()).toEqual(["spec.md"]);
    expect(laptop.listed()).toEqual(["spec.md"]);
    expect(inCloud("nested/old.md")).toMatchObject({
      removed: true,
      content: "",
    });
  });

  test("a doc taken out with remove-doc stays gone on every machine", async () => {
    laptop.label("spec.md", { title: "Spec" });
    await laptop.sync();
    await desktop.sync();
    const result = laptop.removeDoc("spec.md", "--delete-file");
    expect(result).toMatchObject({ exitCode: 0 });

    // Twice round, so neither machine nor the cloud hands it back.
    for (let round = 0; round < 2; round += 1) {
      expect(await laptop.sync()).toMatchObject({ exitCode: 0 });
      expect(await desktop.sync()).toMatchObject({ exitCode: 0 });
    }

    for (const device of [laptop, desktop]) {
      expect(device.has("spec.md")).toBe(false);
      expect(device.listed()).not.toContain("spec.md");
    }
    expect(inCloud("spec.md")).toMatchObject({ removed: true });
  });

  test("a doc moved to the repository and then unlisted stays gone too", async () => {
    laptop.write("plan.md.eqnx-pointer.json", POINTER);
    await laptop.sync();
    await desktop.sync();
    expect(desktop.has("plan.md.eqnx-pointer.json")).toBe(true);

    expect(laptop.removeDoc("plan.md")).toMatchObject({ exitCode: 0 });
    for (let round = 0; round < 2; round += 1) {
      await laptop.sync();
      await desktop.sync();
    }
    expect(laptop.has("plan.md.eqnx-pointer.json")).toBe(false);
    expect(desktop.has("plan.md.eqnx-pointer.json")).toBe(false);
  });

  test("remove-doc waits until a conflict in the doc is settled", async () => {
    laptop.write("spec.md", "here");
    chat("spec.md", "there");
    await laptop.sync();
    const result = laptop.removeDoc("spec.md", "--delete-file");
    expect(result).toMatchObject({ exitCode: 1 });
    expect(result.stderr).toContain("spec.eqnx-cloud-conflict.md");
    expect(laptop.read("spec.md")).toBe("here");
  });

  test("a renamed doc moves", async () => {
    renameSync(laptop.path("spec.md"), laptop.path("design.md"));
    await laptop.sync();
    await desktop.sync();
    expect(desktop.files()).toEqual(["design.md"]);
  });

  test("an edit here outlives a removal elsewhere, with a note about it", async () => {
    laptop.write("spec.md", "still needed");
    desktop.remove("spec.md");
    await desktop.sync();
    const result = await laptop.sync();

    expect(laptop.read("spec.md")).toBe("still needed");
    expect(laptop.read("spec.eqnx-cloud-conflict.md")).toContain("was removed");
    expect(result.stdout).toContain("removed in the cloud");
    expect(laptop.conflicts()).toMatchObject([{ removedInCloud: true }]);
    expect(inCloud("spec.md")!.conflictedAt).not.toBeNull();

    laptop.remove("spec.eqnx-cloud-conflict.md");
    await laptop.sync();
    await desktop.sync();
    expect(desktop.read("spec.md")).toBe("still needed");
    expect(inCloud("spec.md")!.conflictedAt).toBeNull();
  });

  test("accepting the removal clears the conflict", async () => {
    laptop.write("spec.md", "still needed");
    desktop.remove("spec.md");
    await desktop.sync();
    await laptop.sync();
    laptop.remove("spec.md");
    laptop.remove("spec.eqnx-cloud-conflict.md");
    await laptop.sync();
    expect(inCloud("spec.md")).toMatchObject({
      removed: true,
      conflictedAt: null,
    });
    expect(laptop.files()).toEqual([]);
  });

  test("an edit elsewhere outlives a removal here", async () => {
    laptop.remove("spec.md");
    chat("spec.md", "still needed");
    await laptop.sync();
    expect(laptop.read("spec.md")).toBe("still needed");
    expect(inCloud("spec.md")).toMatchObject({ removed: false });
  });

  test("the same, when the edit lands just before the removal is sent", async () => {
    laptop.remove("spec.md");
    const fetch: typeof globalThis.fetch = async (input, init) => {
      if (String(input).endsWith("/api/sync/push")) chat("spec.md", "just now");
      return cloud.fetch(input, init);
    };
    await runSyncCommand(laptop.machine.env, { fetch });
    expect(laptop.read("spec.md")).toBe("just now");
    // Refused, then settled without anybody's help.
    expect(inCloud("spec.md")!.conflictedAt).toBeNull();
  });

  test("a doc made again after its removal is a new doc", async () => {
    laptop.remove("spec.md");
    await laptop.sync();
    laptop.write("spec.md", "second life");
    await laptop.sync();
    await desktop.sync();
    expect(desktop.read("spec.md")).toBe("second life");
  });

  test("losing the whole docs folder downloads it again and removes nothing", async () => {
    laptop.write("two.md", "two");
    await laptop.sync();
    rmSync(laptop.docs, { recursive: true });
    await laptop.sync();
    expect(laptop.files()).toEqual(["spec.md", "two.md"]);
    expect(cloud.sync.paths(taskId)).toEqual(["spec.md", "two.md"]);
  });
});

describe("offline and interrupted", () => {
  test("work goes on offline and arrives later", async () => {
    cloud.sync.offline = true;
    laptop.write("spec.md", "written on a train");
    expect(await laptop.sync()).toMatchObject({
      exitCode: 1,
      stderr: "Sync failed: could not reach the sync server\n",
    });
    expect(laptop.read("spec.md")).toBe("written on a train");
    cloud.sync.offline = false;
    await laptop.sync();
    await desktop.sync();
    expect(desktop.read("spec.md")).toBe("written on a train");
  });

  test("a lost answer is recognised as this machine's own write", async () => {
    cloud.sync.loseNextAnswer = true;
    laptop.write("spec.md", "sent once");
    expect((await laptop.sync()).exitCode).toBe(1);
    laptop.write("spec.md", "and edited since");
    expect((await laptop.sync()).exitCode).toBe(0);
    expect(laptop.files()).toEqual(["spec.md"]);
    expect(inCloud("spec.md")).toMatchObject({
      revision: 3,
      content: "and edited since",
    });
  });

  test("a server that lost a doc gets it back", async () => {
    const fresh = new FakeCloud({
      token: "token",
      user: { id: "user", name: "Ada", email: "ada@example.test" },
    });
    laptop.write("spec.md", "v2");
    await runSyncCommand(laptop.machine.env, { fetch: fresh.fetch });
    expect(fresh.sync.doc(taskId, "spec.md")).toMatchObject({
      revision: 1,
      content: "v2",
    });
  });
});

describe("paths from the cloud", () => {
  test.each(["../escape.md", "/tmp/escape.md", "a/../../escape.md", "a\\b.md"])(
    "%s is refused and reported, and the rest still arrives",
    async (path) => {
      cloud.sync.plant({ taskId, path, content: "bad" });
      chat("good.md", "good");
      const result = await laptop.sync();
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain(path);
      expect(laptop.files()).toEqual(["good.md", "spec.md"]);
      expect(existsSync(join(laptop.docs, "..", "escape.md"))).toBe(false);
    },
  );

  test("nothing is written through a link out of the docs folder", async () => {
    const outside = join(root, "outside");
    mkdirSync(outside);
    writeFileSync(join(outside, "secret.md"), "secret");
    symlinkSync(outside, laptop.path("linked"));
    symlinkSync(join(outside, "secret.md"), laptop.path("file.md"));
    cloud.sync.plant({ taskId, path: "linked/new.md", content: "bad" });
    cloud.sync.plant({ taskId, path: "file.md", content: "bad" });
    const result = await laptop.sync();

    expect(result.stderr).toContain("is a link");
    expect(readdirSync(outside)).toEqual(["secret.md"]);
    expect(readFileSync(join(outside, "secret.md"), "utf8")).toBe("secret");
    // Nor is anything behind a link sent.
    expect(cloud.stored).not.toContain('"secret"');

    // Once the link is out of the way the doc is taken.
    rmSync(laptop.path("linked"));
    rmSync(laptop.path("file.md"));
    await laptop.sync();
    expect(laptop.read("linked/new.md")).toBe("bad");
  });

  test("the cloud cannot plant a conflict file", async () => {
    cloud.sync.plant({
      taskId,
      path: "spec.eqnx-cloud-conflict.md",
      content: "bad",
    });
    await laptop.sync();
    expect(laptop.files()).toEqual(["spec.md"]);
  });
});

test("a doc over the limit stays here and is reported, without holding up the rest", async () => {
  laptop.write("huge.log", "x".repeat(1024 * 1024 + 1));
  laptop.write("small.md", "small");
  const result = await laptop.sync();
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain("checkout/huge.log: it is larger than 1 MiB");
  expect(cloud.sync.paths(taskId)).toEqual(["small.md", "spec.md"]);
});

test("many large docs go up in requests the server accepts", async () => {
  for (let index = 0; index < 10; index += 1) {
    laptop.write(`big-${index}.txt`, `${index}`.repeat(1024 * 1024));
  }
  expect((await laptop.sync()).exitCode).toBe(0);
  expect(cloud.sync.paths(taskId)).toHaveLength(11);
});

describe("state.md", () => {
  const prose = "# Checkout\n\n## Next step\n\nShip it.";

  test("prose from chat gets this machine's footer and a current stamp, and is not sent back", async () => {
    chat("state.md", prose);
    await laptop.sync();
    const text = laptop.read("state.md");
    expect(text).toContain("Ship it.");
    expect(text).toContain("(spec.md)");
    const fresh = laptop.store((store) =>
      computeStateFreshness(laptop.docs, store.listDocsForTask(taskId)),
    );
    expect(fresh.needsProsePass).toBe(false);
    expect(fresh.stamp?.writtenAt).toBe(inCloud("state.md")!.modifiedAt);

    await laptop.sync();
    expect(inCloud("state.md")).toMatchObject({ revision: 1 });
  });

  test("a footer that differs between machines is not an edit", async () => {
    laptop.write("state.md", `${prose}\n`);
    await laptop.sync();
    await desktop.sync();
    chat("extra.md", "one more doc");
    await laptop.sync();
    await desktop.sync();
    expect(desktop.read("state.md")).toContain("(extra.md)");
    expect(inCloud("state.md")).toMatchObject({ revision: 1 });
  });

  test("an empty one made on bind neither syncs nor stands in the way", async () => {
    laptop.write("state.md", "# Checkout\n");
    await laptop.sync();
    expect(inCloud("state.md")).toBeUndefined();
    chat("state.md", prose);
    await laptop.sync();
    expect(laptop.read("state.md")).toContain("Ship it.");
    expect(laptop.files()).toEqual(["spec.md", "state.md"]);
  });

  test("prose changed in two places is a conflict like any other", async () => {
    laptop.write("state.md", `${prose}\n`);
    await laptop.sync();
    laptop.write("state.md", "# Checkout\n\nLaptop prose.\n");
    chat("state.md", "# Checkout\n\nChat prose.\n");
    await laptop.sync();
    expect(laptop.read("state.md")).toContain("Laptop prose.");
    expect(laptop.read("state.eqnx-cloud-conflict.md")).toContain("Chat prose.");
  });
});

test("a store synced by an older version keeps its docs and starts afresh", async () => {
  // No revision has ever been seen, but the files are there on both sides.
  laptop.store((store) => store.resetSync());
  desktop.store((store) => store.resetSync());
  desktop.write("spec.md", "changed before updating");
  await laptop.sync();
  await desktop.sync();
  expect(laptop.files()).toEqual(["spec.md"]);
  expect(desktop.read("spec.md")).toBe("changed before updating");
  expect(desktop.read("spec.eqnx-cloud-conflict.md")).toBe("# Spec\n\nv1\n");
});
