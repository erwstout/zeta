import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { markdown } from "../plugins/markdown.ts";
/** One HTML file with everything in it. */
const single: Plugin = {
  name: "single",
  enforce: "post",
  generateBundle(_, bundle) {
    const html = bundle["index.html"]!;
    if (html.type !== "asset") return;
    let s = String(html.source);
    for (const [k, f] of Object.entries(bundle)) {
      if (k.endsWith(".js") && f.type === "chunk") {
        s = s.replace(/<script type="module"[^>]*src="[^"]*"><\/script>/, "");
        const code = f.code.replace(/<\/script/g, "<\\/script");
        s = s.replace("</body>", () => `<script type="module">${code}</script></body>`);
        delete bundle[k];
      }
      if (k.endsWith(".css") && f.type === "asset") {
        s = s.replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${f.source}</style>`);
        delete bundle[k];
      }
    }
    html.source = s;
  },
};
export default defineConfig({
  root: import.meta.dirname,
  base: "./",
  plugins: [markdown(), react(), tailwindcss(), single],
  resolve: {
    alias: {
      "radix-ui":
        "/home/user/zeta/node_modules/.pnpm/radix-ui@1.9.1_@types+react-dom@19.3.0_@types+react@19.3.4__@types+react@19.3.4_react-d_5feadee60fcdad73f14c2ca0ad61af24/node_modules/radix-ui",
      vitest: `${import.meta.dirname}/vitest-stub.ts`,
    },
  },
  build: {
    outDir: "/tmp/stk/out",
    emptyOutDir: true,
    assetsInlineLimit: 1e8,
    cssCodeSplit: false,
    modulePreload: false,
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
