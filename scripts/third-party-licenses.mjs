// Writes the license texts of every npm package the given workspace packages
// ship. MIT, ISC, OFL and the like ask for their text to travel with copies.
// Usage: node scripts/third-party-licenses.mjs <output file> <pnpm filter>...
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [output, ...filters] = process.argv.slice(2);
if (!output || !filters.length) throw new Error("Usage: third-party-licenses.mjs <output file> <pnpm filter>...");

/** @type {Record<string, { name: string, versions: string[], paths: string[], license: string, homepage?: string }[]>} */
const byLicense = JSON.parse(
  execFileSync("pnpm", ["licenses", "list", "--prod", "--json", ...filters.flatMap((f) => ["--filter", f])], { encoding: "utf8" }),
);

const sections = Object.values(byLicense)
  .flat()
  .sort((a, b) => a.name.localeCompare(b.name, "en"))
  .map(({ name, versions, paths, license, homepage }) => {
    // One text per package: it doesn't change between two installed versions.
    const folder = paths[0] ?? "";
    const files = readdirSync(folder).filter((file) => /^(licen[cs]e|copying|notice)/i.test(file));
    const texts = files.map((file) => readFileSync(join(folder, file), "utf8").trim());
    return [`${name} ${versions.join(", ")} (${license})`, homepage, ...texts].filter(Boolean).join("\n\n");
  });
if (!sections.length) throw new Error(`No packages found for ${filters.join(" ")}`);

const rule = `\n\n${"=".repeat(80)}\n\n`;
writeFileSync(output, `ZETA includes these packages. Thank you!${rule}${sections.join(rule)}\n`);
console.log(`Wrote ${sections.length} licenses to ${output}`);
