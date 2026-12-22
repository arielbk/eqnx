import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * The product page. A second entry beside the board rather than its own
 * package, so the pieces of the app on it are the app's own components.
 */
export default defineConfig({
  root: path.resolve(import.meta.dirname, "site"),
  plugins: [tailwindcss(), react()],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
  },
  build: { outDir: "../dist-site", emptyOutDir: true },
  server: { port: 3100 },
  preview: { port: 3101 },
});
