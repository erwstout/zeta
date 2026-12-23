import { defineConfig } from "tsup";

export default defineConfig(({ watch }) => ({
  entry: ["src/index.ts"],
  format: ["esm"],
  dts: false, // declarations come from tsc (TypeScript 7 has no compiler API for tsup)
  sourcemap: true,
  // `pnpm dev` runs next to a web app that is using dist/: don't empty it, and
  // refresh the parts tsup doesn't make.
  clean: !watch,
  onSuccess: watch ? "node scripts/gen-tokens.ts && node scripts/copy-css.ts && tsc -p tsconfig.build.json" : undefined,
  treeshake: true,
  external: ["react", "react-dom", "react/jsx-runtime"],
}));
