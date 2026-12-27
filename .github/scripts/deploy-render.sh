#!/usr/bin/env bash
# Tells Render to deploy one commit of this repo to the demo.
# Render turns the service's own auto-deploys off when it gets a commit this way,
# so from then on only the workflows decide what the demo runs.
# Then waits until the demo answers with the new version: Render can accept a
# deploy and not start it.
# Usage: deploy-render.sh <commit SHA> <version>
# Needs: RENDER_DEPLOY_HOOK_URL (Render → the service → Settings → Deploy Hook)
set -euo pipefail
demo=https://zeta-demo.onrender.com
[ -n "${RENDER_DEPLOY_HOOK_URL:-}" ] || { echo "::error::Add the RENDER_DEPLOY_HOOK_URL secret: see \"Trying a release first\" in docs/releasing.md."; exit 1; }
# A Blueprint has a hook too. It answers happily, but only syncs render.yaml.
[[ "$RENDER_DEPLOY_HOOK_URL" == */deploy/srv-*\?key=* ]] || { echo "::error::RENDER_DEPLOY_HOOK_URL isn't a service's Deploy Hook (…/deploy/srv-…?key=…). Copy it from zeta-demo → Settings → Deploy Hook, not from the Blueprint."; exit 1; }

health() { curl -sS --max-time 10 "$demo/api/health" 2>&1 || true; }
echo "Before: $(health)"
# 200 names the new deploy; 202 means that it waits for another one.
response=$(curl -sS --retry 3 --max-time 60 -w '\nHTTP %{http_code}' -X POST "$RENDER_DEPLOY_HOOK_URL&ref=$1")
echo "Render's answer for $1: $response"
[[ "$response" == *"HTTP 20"[02] ]] || { echo "::error::Render refused the deploy."; exit 1; }

for _ in $(seq 1 40); do
  now=$(health)
  if grep -qF "\"version\":\"$2\"" <<< "$now"; then echo "The demo runs $2"; exit; fi
  sleep 10
done
echo "::error::Render took the deploy, but after 7 minutes $demo still answers: $now. See the service's Events on Render."
exit 1
