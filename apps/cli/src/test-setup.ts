// Global test guard: no test may reach a real sync server.
//
// Many CLI tests run with an isolated TRACE_DB but inherit the developer's real
// environment, sign-in included, and without a configured server the CLI uses
// the hosted one. So whatever inherits this process's environment gets an
// address nothing answers, and a test that passes its own environment and
// forgets the server is stopped at `fetch`.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";
import { DEFAULT_SERVER_URL } from "@trace/core";

// Nor may one find the developer's own sign-in, store or login service.
const home = mkdtempSync(join(tmpdir(), "eqnx-test-home-"));
afterAll(() => rmSync(home, { recursive: true, force: true }));

Object.assign(process.env, {
  HOME: home,
  TRACE_SERVER_URL: "http://127.0.0.1:9",
});

const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.startsWith(DEFAULT_SERVER_URL)) {
    return Promise.reject(new Error("A test tried to reach the hosted service"));
  }
  return realFetch(input, init);
};
