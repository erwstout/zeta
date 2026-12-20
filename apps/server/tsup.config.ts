import { readFileSync } from "node:fs";
import { defineConfig } from "tsup";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as {
  version: string;
};

// Self-contained (no node_modules in the Docker image). Lazy imports, like the
// password checker, become their own chunks in dist/ and load on first use.
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  platform: "node",
  target: "node26",
  outDir: "dist",
  clean: true,
  noExternal: [/.*/],
  // Keep "node:" prefixes: node:sqlite has no bare alias.
  removeNodeProtocol: false,
  define: { __ZETA_VERSION__: JSON.stringify(process.env.ZETA_VERSION || version) },
  banner: {
    // Some bundled deps call require(); give ESM a require.
    js: "import { createRequire as __zetaCreateRequire } from 'node:module'; const require = __zetaCreateRequire(import.meta.url);",
  },
});
