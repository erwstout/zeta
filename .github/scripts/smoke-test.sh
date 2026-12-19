#!/usr/bin/env bash
# Starts a ZETA image and checks it gets healthy and serves the web app.
# Usage: smoke-test.sh <image> [expected version] [platform, e.g. linux/arm64]
# Another platform runs under QEMU (docker/setup-qemu-action), so it waits longer.
set -euo pipefail
image=$1
expected=${2:-}
platform=${3:-}

run_args=(-d --name zeta-smoke -p 8080:8080)
tries=30
if [ -n "$platform" ]; then
  run_args+=(--platform "$platform")
  docker pull --quiet --platform "$platform" "$image" >/dev/null
  tries=90
fi
docker run "${run_args[@]}" "$image" >/dev/null
trap 'docker logs zeta-smoke; docker rm -f zeta-smoke >/dev/null' EXIT

for _ in $(seq 1 "$tries"); do
  [ "$(docker inspect --format '{{.State.Health.Status}}' zeta-smoke)" = healthy ] && break
  sleep 2
done

health=$(curl -fsS http://localhost:8080/api/health)
echo "$health"
curl -fsS http://localhost:8080/library | grep -q '<div id="root">'
[ "$(docker inspect --format '{{.State.Health.Status}}' zeta-smoke)" = healthy ]
if [ -n "$expected" ]; then
  echo "$health" | grep -q "\"version\":\"$expected\"" || { echo "expected version $expected"; exit 1; }
fi
echo "Smoke test passed: $image ${platform}"
