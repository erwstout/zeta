// Asks semantic-release, without changing anything, which version the commits
// on this branch call for: main, or a release/* branch as if it were merged.
// Writes `version` (empty when no release is due) to $GITHUB_OUTPUT so the
// image can be built and tested before the release exists.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import semanticRelease from "semantic-release";

const branch = process.env.GITHUB_REF_NAME ?? "";
const candidate = branch.startsWith("release/");
const result = await semanticRelease({ dryRun: true, ...(candidate && { branches: [branch] }) });
const version = result ? result.nextRelease.version : "";
console.log(version ? `Next release: ${version}` : "No release due.");

// semantic-release only sees tags in this branch's history, so a release made on main since isn't one.
if (candidate && version && execFileSync("git", ["tag", "--list", `v${version}`], { encoding: "utf8" }).trim()) {
  console.log(`::error::${version} is already released. Rebase ${branch} on main and rename it to the next version.`);
  process.exit(1);
}

// The commits decide the version, not the branch name. Say so now rather than after the merge.
const named = branch.match(/^release\/v?(\d+\.\d+\.\d+)$/)?.[1];
if (candidate && version && named && named !== version) {
  console.log(`::error::These commits release ${version}, but the branch is ${branch}. Rename it to release/${version}, or bring it up to date with main.`);
  process.exit(1);
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\n`);
