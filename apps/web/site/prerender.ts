// Writes the rendered page into the built index.html, so the copy is there
// before any script runs. Runs after both Vite builds; see `build:site`.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const app = path.resolve(import.meta.dirname, "..");
const serverDir = path.join(app, "dist-site-ssr");
const htmlPath = path.join(app, "dist-site", "index.html");

const { render } = (await import(
  pathToFileURL(path.join(serverDir, "entry-server.js")).href
)) as { render: () => string };

const html = readFileSync(htmlPath, "utf8");
if (!html.includes("<!--app-->")) throw new Error("no slot for the page");
writeFileSync(
  htmlPath,
  html.replace("<!--app-->", () => render()),
);
rmSync(serverDir, { recursive: true });
