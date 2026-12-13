import { defineConfig } from "vite";

// Data lives in the repo-level public/ folder, next to the pipeline that writes it.
export default defineConfig({
  publicDir: "../public",
  build: { outDir: "dist", chunkSizeWarningLimit: 1600 },
});
