#!/usr/bin/env bash
# Starts a ZETA image and checks it gets healthy and serves the web app.
# Usage: smoke-test.sh <image> [expected version]
set -euo pipefail
image=$1
expected=${2:-}

docker run -d --name zeta-smoke -p 8080:8080 "$image" >/dev/null
trap 'docker logs zeta-smoke; docker rm -f zeta-smoke >/dev/null' EXIT

# Docker's own health check.
healthy() { [ "$(docker inspect --format '{{.State.Health.Status}}' zeta-smoke)" = healthy ]; }
for _ in $(seq 1 30); do
  healthy && break
  sleep 2
done
healthy || { echo "not healthy"; exit 1; }

# Read whole responses before grep: `curl | grep -q` can fail on SIGPIPE under pipefail.
health=$(curl -fsS http://localhost:8080/api/health)
echo "$health"
page=$(curl -fsS http://localhost:8080/library)
grep -q '<div id="root">' <<< "$page" || { echo "web app not served"; exit 1; }
# The main bundle must come compressed, and unpack to exactly the plain file.
# curl needs Brotli support for this (Ubuntu's has it).
asset=$(grep -m 1 -o '/assets/index-[^"]*\.js' <<< "$page") || { echo "main bundle not found in the page"; exit 1; }
bundle="http://localhost:8080$asset"
plain=$(curl -fsS "$bundle" | sha256sum)
for encoding in br gzip; do
  headers=$(curl -fsS -o /dev/null -D - -H "Accept-Encoding: $encoding" "$bundle")
  grep -qi "^content-encoding: $encoding" <<< "$headers" || { echo "$bundle not served as $encoding"; exit 1; }
  unpacked=$(curl -fsS --compressed -H "Accept-Encoding: $encoding" "$bundle" | sha256sum)
  [ "$unpacked" = "$plain" ] || { echo "$encoding bundle differs from the plain one"; exit 1; }
done
# Source maps are for debugging a build at home: megabytes nobody loads.
maps=$(docker exec zeta-smoke find /app -name '*.map')
[ -z "$maps" ] || { echo "source maps in the image: $maps"; exit 1; }
if [ -n "$expected" ]; then
  grep -q "\"version\":\"$expected\"" <<< "$health" || { echo "expected version $expected"; exit 1; }
fi
echo "Smoke test passed: $image"
