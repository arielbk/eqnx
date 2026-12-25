import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, vi } from "vitest";
import { APP_URL } from "../links.ts";
import worker from "./worker.ts";

const PAGE = "the product page";

function setup(init?: ResponseInit) {
  const assets = vi.fn(
    async () =>
      new Response(init?.status === 304 ? null : PAGE, {
        headers: {
          "Cache-Control": "public, max-age=0, must-revalidate",
          ETag: '"page"',
        },
        ...init,
      }),
  );
  const request = (cookie?: string, requestInit?: RequestInit, pathname = "/") =>
    worker.fetch(
      new Request(`https://eqnx.ai${pathname}`, {
        ...requestInit,
        headers: cookie === undefined ? {} : { Cookie: cookie },
      }),
      { ASSETS: { fetch: assets } },
    );
  return { assets, request };
}

test.each([
  "eqnx_app=1",
  "theme=dark; eqnx_app=1",
  "eqnx_app=1; theme=dark",
  "a=b;eqnx_app=1;c=d",
])("sends a browser that uses the app to it: %s", async (cookie) => {
  const { assets, request } = setup();
  const response = await request(cookie);

  expect(response.status).toBe(302);
  expect(response.headers.get("Location")).toBe(`${APP_URL}/`);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(response.headers.get("Vary")).toBe("Cookie");
  expect(assets).not.toHaveBeenCalled();
});

test("redirects HEAD the same way", async () => {
  const { request } = setup();
  expect((await request("eqnx_app=1", { method: "HEAD" })).status).toBe(302);
});

test.each([
  undefined,
  "",
  "theme=dark",
  "eqnx_app=",
  "eqnx_app=0",
  "eqnx_app=10",
  "eqnx_app=1x",
  "not_eqnx_app=1",
  "eqnx_app_old=1",
  "EQNX_APP=1",
  "theme=eqnx_app=1",
])("serves the product page otherwise: %s", async (cookie) => {
  const { request } = setup();
  const response = await request(cookie);

  expect(response.status).toBe(200);
  expect(await response.text()).toBe(PAGE);
  expect(response.headers.get("ETag")).toBe('"page"');
  expect(response.headers.get("Cache-Control")).toBe("private, no-cache");
  expect(response.headers.get("Vary")).toBe("Cookie");
});

test("keeps other Vary values", async () => {
  const { request } = setup({ headers: { Vary: "Accept-Encoding" } });
  expect((await request()).headers.get("Vary")).toBe("Accept-Encoding, Cookie");
});

test("passes a revalidation through", async () => {
  const { request } = setup({ status: 304 });
  const response = await request();
  expect(response.status).toBe(304);
  expect(response.headers.get("Cache-Control")).toBe("private, no-cache");
});

test("leaves every other path to the static files", async () => {
  const { assets, request } = setup();
  const response = await request("eqnx_app=1", undefined, "/home");
  expect(response.status).toBe(200);
  expect(assets).toHaveBeenCalledOnce();
  expect(response.headers.get("Cache-Control")).toContain("public");
});

// Pages does not apply `_headers` to what a worker answers.
test("sends the page's own headers from _headers", async () => {
  const file = readFileSync(
    path.resolve(import.meta.dirname, "../public/_headers"),
    "utf8",
  );
  const rules = [
    ...(file.split("\n\n")[0] ?? "").matchAll(/^ {2}([\w-]+): (.+)$/gm),
  ];
  expect(rules.length).toBeGreaterThan(0);

  const { request } = setup();
  for (const response of [await request(), await request("eqnx_app=1")])
    for (const [, name, value] of rules)
      expect(response.headers.get(name!)).toBe(value);
});
