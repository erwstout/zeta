import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { markdown } from "./plugins/markdown.ts";

// Dev: `pnpm dev` here and `pnpm dev` in apps/server; /api is proxied to it.
export default defineConfig({
  plugins: [markdown(), react(), tailwindcss()],
  server: {
    proxy: { "/api": `http://localhost:${process.env.ZETA_API_PORT ?? 8080}` },
  },
  // Hidden maps: generated for debugging, but the page never links them.
  build: { outDir: "dist", sourcemap: "hidden" },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
  },
});
