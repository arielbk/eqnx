import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/**
 * The product page. A second entry beside the board rather than its own
 * package, so the pieces of the app on it are the app's own components.
 */
export default defineConfig({
  root: path.resolve(import.meta.dirname, "site"),
  plugins: [tailwindcss(), react(), edgeWorker()],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
  },
  build: {
    outDir: "../dist-site",
    emptyOutDir: true,
    rollupOptions: {
      input: ["index.html", "privacy.html"].map((page) =>
        path.resolve(import.meta.dirname, "site", page),
      ),
    },
  },
  server: { port: 3100 },
  preview: { port: 3101 },
});

/** Emits the Cloudflare Pages worker into the site's output, and only there. */
function edgeWorker(): Plugin {
  return {
    name: "eqnx-site-edge-worker",
    apply: (_config, { command, isSsrBuild }) =>
      command === "build" && !isSsrBuild,
    buildStart() {
      this.emitFile({
        type: "chunk",
        id: path.resolve(import.meta.dirname, "site/edge/worker.ts"),
        fileName: "_worker.js",
        preserveSignature: "strict",
      });
    },
  };
}
