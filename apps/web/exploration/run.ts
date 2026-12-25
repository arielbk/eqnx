// Explores the board at phone and desktop size with Bombadil. See README.md.
//
//   BOMBADIL=/path/to/bombadil node apps/web/exploration/run.ts
//
// With no --origin, each size gets its own throwaway store and server, so one
// run's clicks never show up in the other.

/* eslint-disable turbo/no-undeclared-env-vars -- run by hand, never by turbo */

import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const SIZES = [
  { name: "phone", width: 390, height: 844 },
  { name: "desktop", width: 1440, height: 900 },
];

const { values } = parseArgs({
  options: {
    origin: { type: "string" },
    seconds: { type: "string", default: "45" },
  },
});

const repo = resolve(import.meta.dirname, "../../..");
const bombadil = process.env.BOMBADIL ?? "bombadil";
const cookie = process.env.BOARD_COOKIE;
const out = mkdtempSync(join(tmpdir(), "board-exploration-"));

/** Serves a freshly seeded board, and never sees the real home directory. */
async function serveThrowawayBoard(name: string) {
  const home = join(out, name, "home");
  mkdirSync(home, { recursive: true });
  // The seed script wipes and fills `.trace-demo` in whatever HOME it is given.
  execFileSync("node", [join(repo, "scripts/seed-demo-sandbox.ts")], {
    env: { PATH: process.env.PATH, HOME: home },
    stdio: "ignore",
  });
  const server = spawn("node", [join(import.meta.dirname, "serve.ts")], {
    env: {
      PATH: process.env.PATH,
      HOME: home,
      TRACE_DB: join(home, ".trace-demo/trace.sqlite"),
      TRACE_WEB_ORIGIN: "",
      // Nowhere: without one it would sign in to the real sync server.
      TRACE_SERVER_URL: "http://127.0.0.1:9",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const origin = await new Promise<string>((ready, failed) => {
    server.stdout.once("data", (line) => ready(String(line).trim()));
    server.once("exit", (code) =>
      failed(new Error(`serve exited with ${code}`)),
    );
  });
  return { origin, stop: () => server.kill() };
}

/** Code 0 is clean, 2 is a broken property. */
async function explore({ name, width, height }: (typeof SIZES)[number]) {
  const board = values.origin
    ? { origin: values.origin, stop: () => {} }
    : await serveThrowawayBoard(name);
  const trace = join(out, `${name}.trace`);
  try {
    const run = spawn(
      bombadil,
      [
        ...["browser", "test", "--headless"],
        ...["--time-limit", `${values.seconds}s`],
        ...["--width", `${width}`, "--height", `${height}`],
        ...["--output-path", trace],
        ...(cookie ? ["--cookie", cookie] : []),
        board.origin,
        join(import.meta.dirname, "board.properties.ts"),
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let log = "";
    run.stdout.on("data", (chunk: Buffer) => (log += String(chunk)));
    run.stderr.on("data", (chunk: Buffer) => (log += String(chunk)));
    const code = await new Promise<number>((done, failed) => {
      run.once("error", failed);
      run.once("close", (exit) => done(exit ?? 1));
    });
    writeFileSync(join(out, `${name}.log`), log);
    return { name, code, log };
  } finally {
    board.stop();
  }
}

if (!values.origin) {
  execFileSync("pnpm", ["--filter", "@trace/web", "build"], {
    cwd: repo,
    stdio: "ignore",
  });
}

// Two runs against one shared board would change tasks under each other.
const results = values.origin
  ? [await explore(SIZES[0]!), await explore(SIZES[1]!)]
  : await Promise.all(SIZES.map(explore));

for (const { name, code, log } of results) {
  const broken = new Map<string, number>();
  for (const [, property] of log.matchAll(/^(\w+) was violated:/gm))
    broken.set(property!, (broken.get(property!) ?? 0) + 1);
  const steps = log.match(/^\d\d:\d\d\.\d+ /gm)?.length ?? 0;
  console.log(
    `${name}: ${steps} steps, ${code === 0 ? "nothing broken" : code === 2 ? "broken:" : `failed (${code})\n${log.slice(-2000)}`}`,
  );
  for (const [property, times] of broken)
    console.log(`  ${property} x${times}`);
}
console.log(`\nLogs and traces: ${out}`);
process.exitCode = Math.max(...results.map(({ code }) => code));
