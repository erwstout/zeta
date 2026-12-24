#!/usr/bin/env bash
# Tells Render to deploy one commit of this repo to the demo.
# Render turns the service's own auto-deploys off when it gets a commit this way,
# so from then on only the workflows decide what the demo runs.
# Usage: deploy-render.sh <commit SHA>
# Needs: RENDER_DEPLOY_HOOK_URL (Render → the service → Settings → Deploy Hook)
set -euo pipefail
[ -n "${RENDER_DEPLOY_HOOK_URL:-}" ] || { echo "::error::Add the RENDER_DEPLOY_HOOK_URL secret: see \"Trying a release first\" in the README."; exit 1; }
curl -fsS --retry 3 -o /dev/null -X POST "$RENDER_DEPLOY_HOOK_URL&ref=$1"
echo "Render is deploying $1"
