import { chmodSync, cpSync, existsSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "tsup";

const appRoot = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(appRoot, "../..");
const webDistDir = resolve(repoRoot, "apps/web/dist");
const bundledWebDir = resolve(appRoot, "dist/web");
const skillsSourceDir = resolve(repoRoot, "skills");
const bundledSkillsDir = resolve(appRoot, "dist/skills");
const modSourceDir = resolve(repoRoot, "mods/eqnx-label");
const bundledModDir = resolve(appRoot, "dist/mods/eqnx-label");
/** The parts of the mod that run; its tests and generated types stay behind. */
const MOD_FILES = [
  ".claude-plugin/plugin.json",
  "hooks/hooks.json",
  "hooks/cli.ts",
  "hooks/register.tsx",
  "types/index.d.ts",
];

function copyWebAssets(): void {
  if (!existsSync(resolve(webDistDir, "index.html"))) {
    throw new Error(
      "Web assets are missing at apps/web/dist. Run the web build before the CLI build.",
    );
  }

  rmSync(bundledWebDir, { recursive: true, force: true });
  cpSync(webDistDir, bundledWebDir, { recursive: true });

  rmSync(bundledSkillsDir, { recursive: true, force: true });
  cpSync(skillsSourceDir, bundledSkillsDir, { recursive: true });

  rmSync(bundledModDir, { recursive: true, force: true });
  for (const file of MOD_FILES) {
    cpSync(resolve(modSourceDir, file), resolve(bundledModDir, file));
  }

  chmodSync(resolve(appRoot, "dist", "trace.js"), 0o755);
}

export default defineConfig({
  entry: {
    trace: "src/trace.ts",
  },
  format: ["esm"],
  target: "node22",
  platform: "node",
  splitting: false,
  sourcemap: false,
  clean: true,
  external: ["node:sqlite"],
  noExternal: [
    "@trace/core",
    "@trace/cursor-reader",
    "drizzle-orm",
    "citty",
    "marked",
    "@clack/prompts",
    "fflate",
  ],
  onSuccess: copyWebAssets,
});
