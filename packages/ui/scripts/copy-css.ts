// Copies the raw CSS entry points into dist/ (cross-platform replacement for `cp`).
import { copyFileSync } from "node:fs";

for (const f of ["tokens.css", "theme.css", "fonts.css"]) {
  copyFileSync(new URL(`../src/styles/${f}`, import.meta.url), new URL(`../dist/${f}`, import.meta.url));
}
console.log("copied CSS to dist/");
