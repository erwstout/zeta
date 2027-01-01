import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { preloadFonts } from "@zeta/ui/vite";
import { defineConfig } from "vitest/config";
import { markdown } from "./plugins/markdown.ts";
import { precompress } from "./plugins/precompress.ts";

// Dev: `pnpm dev` here and `pnpm dev` in apps/server; /api is proxied to it.
export default defineConfig({
  plugins: [markdown(), react(), tailwindcss(), preloadFonts(), precompress()],
  server: {
    proxy: { "/api": `http://localhost:${process.env.ZETA_API_PORT ?? 8080}` },
  },
  // Scripts and styles load their files relative to themselves, so they work under any path.
  // index.html keeps addresses from "/": it is also sent for deep links. The server changes them for Home Assistant (homeAssistantPage in app.ts).
  experimental: { renderBuiltUrl: (_file, { hostType }) => (hostType === "html" ? undefined : { relative: true }) },
  // Hidden maps: generated for debugging, but the page never links them.
  // The Docker build deletes them.
  build: {
    outDir: "dist",
    sourcemap: "hidden",
    rolldownOptions: {
      output: {
        // The libraries every page needs get their own file. They rarely change,
        // so after most updates a phone only downloads the app's own code.
        // $initial leaves out libraries only a lazy page or the password checker uses.
        codeSplitting: { groups: [{ name: "vendor", test: /[\\/]node_modules[\\/]/, tags: ["$initial"] }] },
      },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
  },
});
