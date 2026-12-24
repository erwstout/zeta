#!/usr/bin/env bash
# Puts a release candidate on the Render demo. Render builds from a commit, so
# this makes one: deploy/render/Dockerfile with the candidate's image, on the
# generated `render-demo` branch. The release branch itself stays clean.
# Usage: deploy-candidate.sh <image:tag> <version>
# Needs: GITHUB_REF_NAME, GITHUB_SHA, RENDER_DEPLOY_HOOK_URL
set -euo pipefail
cd "$(dirname "$0")/../.."
image=$1
version=$2

# The branch may have moved on, or been released, while this was building.
[ "$(git ls-remote origin "refs/heads/$GITHUB_REF_NAME" | cut -f1)" = "$GITHUB_SHA" ] || { echo "::notice::$GITHUB_REF_NAME has changed since this run started: not deploying."; exit; }
[ -z "$(git ls-remote origin "refs/tags/v$version")" ] || { echo "::notice::$version is already released: not deploying a candidate over it."; exit; }

# Only that one file, and no parent: Render needs nothing else (the Dockerfile
# copies nothing from the repo), and the workflow's token may not push commits
# that change workflow files.
render=deploy/render/Dockerfile
dockerfile=$(sed -E "s|^ARG ZETA_IMAGE=.*|ARG ZETA_IMAGE=$image|" "$render")
grep -qxF "ARG ZETA_IMAGE=$image" <<< "$dockerfile" || { echo "::error::Image not set in $render"; exit 1; }
blob=$(git hash-object -w --stdin <<< "$dockerfile")
GIT_INDEX_FILE=$(mktemp -u)
export GIT_INDEX_FILE
git update-index --add --cacheinfo "100644,$blob,$render"
commit=$(git -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
  commit-tree "$(git write-tree)" -m "chore: demo ${image##*:}")
git push --force origin "$commit:refs/heads/render-demo"
.github/scripts/deploy-render.sh "$commit" "${image##*:}"
