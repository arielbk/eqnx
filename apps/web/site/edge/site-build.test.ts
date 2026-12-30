import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, test } from "vitest";
import { build } from "vite";

const app = path.resolve(import.meta.dirname, "../..");
const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function buildWith(configFile: string, root: string, mode: string) {
  const outDir = await mkdtemp(path.join(tmpdir(), "eqnx-site-build-"));
  directories.push(outDir);
  await build({
    root,
    configFile: path.join(app, configFile),
    mode,
    logLevel: "silent",
    build: { outDir, emptyOutDir: true },
  });
  return outDir;
}

async function scriptsIn(outDir: string): Promise<Map<string, string>> {
  const files = await readdir(outDir, { recursive: true });
  return new Map(
    await Promise.all(
      files
        .filter((file) => file.endsWith(".js"))
        .map(
          async (file) =>
            [file, await readFile(path.join(outDir, file), "utf8")] as const,
        ),
    ),
  );
}

test("the product page ships the redirect, for / only", async () => {
  const outDir = await buildWith(
    "vite.site.config.ts",
    path.join(app, "site"),
    "production",
  );

  const worker = await readFile(path.join(outDir, "_worker.js"), "utf8");
  expect(worker).toContain("eqnx_app=1");
  // One self-contained file: Pages refuses to serve what it would import.
  expect(worker).not.toMatch(/\bimport\b/);
  expect(
    JSON.parse(await readFile(path.join(outDir, "_routes.json"), "utf8")),
  ).toEqual({ version: 1, include: ["/"], exclude: [] });

  const html = await readFile(path.join(outDir, "index.html"), "utf8");
  expect(html).toContain('<link rel="canonical" href="https://eqnx.ai/" />');
  expect(html).not.toContain("_worker");

  // The policy is a plain page: no scripts, and so no counting.
  const policy = await readFile(path.join(outDir, "privacy.html"), "utf8");
  expect(policy).toContain('href="https://eqnx.ai/privacy"');
  expect(policy).toMatch(/<link rel="stylesheet"[^>]+href="\/assets\//);
  expect(policy).not.toContain("<script");
  // Nothing may be left to fill in.
  expect(policy).not.toMatch(/\[[A-Z ]+\]/);

  // Analytics loads after the page, from its own file, and only from here.
  const entry = html.match(/src="\/(assets\/[^"]+\.js)"/)?.[1] ?? "";
  const scripts = await scriptsIn(outDir);
  expect(scripts.get(entry)).toContain("eu.i.posthog.com");
  expect(scripts.get(entry)).not.toContain("$device_id");
  expect([...scripts.values()].join()).toContain("$device_id");
  expect(html).not.toMatch(/posthog/i);
});

// "Without an account EQNX stays local and sends nothing": the local board is
// the build the CLI carries.
test("the local board can send no usage counts", async () => {
  const outDir = await buildWith("vite.config.ts", app, "production");

  const scripts = await scriptsIn(outDir);
  expect(scripts.size).toBeGreaterThan(0);
  for (const code of scripts.values())
    expect(code).not.toMatch(/posthog|phc_/i);
});

test("the hosted board sends its own counts, without PostHog's library", async () => {
  const outDir = await buildWith("vite.config.ts", app, "hosted");

  const code = [...(await scriptsIn(outDir)).values()].join();
  expect(code).toContain("https://eu.i.posthog.com");
  expect(code).not.toContain("$device_id");
});

test("the hosted app never ships it", async () => {
  const outDir = await buildWith("vite.config.ts", app, "hosted");

  const files = await readdir(outDir);
  expect(files).toContain("index.html");
  expect(files).not.toContain("_worker.js");
  expect(files).not.toContain("_routes.json");
  // Pages also picks up a functions folder from where the deploy command runs,
  // and both sites deploy from this one.
  expect(await readdir(app)).not.toContain("functions");
});
