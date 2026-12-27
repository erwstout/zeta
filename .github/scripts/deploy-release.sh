#!/usr/bin/env bash
# Puts the checked out release on the Render demo, unless the demo is trying a
# candidate for a later version (this is a hotfix): older code would then run on
# a database the candidate has already upgraded.
# Usage: deploy-release.sh <version>
# Needs: RENDER_DEPLOY_HOOK_URL
set -euo pipefail
cd "$(dirname "$0")/../.."

if [ -n "$(git ls-remote origin refs/heads/render-demo)" ]; then
  git fetch --quiet --depth 1 origin refs/heads/render-demo
  candidate=$(git show FETCH_HEAD:deploy/render/Dockerfile | sed -n -E 's/^ARG ZETA_IMAGE=.*:([0-9.]+)-rc\..*/\1/p')
  newest=$(printf '%s\n' "$1" "$candidate" | sort -V | tail -1)
  if [ "$newest" != "$1" ]; then
    echo "::notice::The demo is trying $candidate, so it stays there. To put $1 on it instead, see \"Trying a release first\" in docs/releasing.md."
    exit
  fi
fi
.github/scripts/deploy-render.sh "$(git rev-parse HEAD)" "$1"
