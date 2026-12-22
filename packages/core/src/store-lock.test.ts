import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { openTraceStore } from "./store.ts";

test("opening the store waits for another process's write instead of failing", async () => {
  const dir = mkdtempSync(join(tmpdir(), "trace-lock-"));
  const databasePath = join(dir, "trace.sqlite");
  openTraceStore(databasePath).close();

  const holder = spawn(process.execPath, [
    "-e",
    `const { DatabaseSync } = require("node:sqlite");
     const db = new DatabaseSync(process.argv[1]);
     db.exec("BEGIN IMMEDIATE");
     console.log("locked");
     setTimeout(() => { db.exec("COMMIT"); db.close(); }, 400);`,
    databasePath,
  ]);
  try {
    await once(holder.stdout, "data");
    const store = openTraceStore(databasePath);
    expect(store.listTasks()).toEqual([]);
    store.close();
  } finally {
    if (holder.exitCode === null) await once(holder, "exit");
    rmSync(dir, { recursive: true, force: true });
  }
});
