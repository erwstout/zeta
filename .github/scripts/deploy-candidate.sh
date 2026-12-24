#!/usr/bin/env bash
# Puts a release candidate on the Render demo. Render builds from a commit, so
# this makes one: the release branch plus the candidate's image in
# deploy/render/Dockerfile, on the generated `render-demo` branch. The release
# branch itself stays clean.
# Usage: deploy-candidate.sh <image:tag> <version>
# Needs: GITHUB_REF_NAME, GITHUB_SHA, RENDER_DEPLOY_HOOK_URL
set -euo pipefail
cd "$(dirname "$0")/../.."
image=$1
version=$2

# The branch may have moved on, or been released, while this was building.
[ "$(git ls-remote origin "refs/heads/$GITHUB_REF_NAME" | cut -f1)" = "$GITHUB_SHA" ] || { echo "::notice::$GITHUB_REF_NAME has changed since this run started: not deploying."; exit; }
[ -z "$(git ls-remote origin "refs/tags/v$version")" ] || { echo "::notice::$version is already released: not deploying a candidate over it."; exit; }

render=deploy/render/Dockerfile
sed -i -E "s|^ARG ZETA_IMAGE=.*|ARG ZETA_IMAGE=$image|" "$render"
grep -qxF "ARG ZETA_IMAGE=$image" "$render" || { echo "::error::Image not set in $render"; exit 1; }
git -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
  commit --quiet -m "chore: demo ${image##*:}" -- "$render"
git push --force origin HEAD:refs/heads/render-demo
.github/scripts/deploy-render.sh "$(git rev-parse HEAD)"
