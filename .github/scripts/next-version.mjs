// Asks semantic-release, without changing anything, which version the commits
// on main call for. Writes `version` (empty when no release is due) to
// $GITHUB_OUTPUT so the image can be built and tested before the release exists.
import { appendFileSync } from "node:fs";
import semanticRelease from "semantic-release";

const result = await semanticRelease({ dryRun: true });
const version = result ? result.nextRelease.version : "";
console.log(version ? `Next release: ${version}` : "No release due.");
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\n`);
