#!/usr/bin/env bash
# Builds the Render demo on top of a local ZETA image and runs it the way Render
# does: a root-owned disk at /data, PORT=10000, a public host name.
# Usage: smoke-test-render.sh <image>
set -euo pipefail
name=zeta-render-smoke
data=$(mktemp -d)
jar=$(mktemp)

# --builder default: only that builder sees local images.
docker buildx build --builder default --load --quiet --build-arg ZETA_IMAGE="$1" -t zeta:render "$(dirname "$0")/../../deploy/render"

cleanup() {
  docker logs "$name" || true
  docker rm -f "$name" >/dev/null || true
  sudo rm -rf "$data"
  rm -f "$jar"
}
trap cleanup EXIT

sudo chown root:root "$data"
docker run -d --name "$name" -p 10000:10000 -e PORT=10000 -e ZETA_ALLOWED_HOSTS='*' -v "$data:/data" zeta:render >/dev/null
for _ in $(seq 1 30); do
  curl -fsS -o /dev/null http://localhost:10000/api/health 2>/dev/null && break
  sleep 2
done
curl -fsS -H 'Host: zeta-demo.onrender.com' http://localhost:10000/api/health && echo
# The proxy headers are read: ZETA knows it is on https, so it takes a write from its own https page.
# From inside the container, because its own address is on the trusted list and Docker's gateway isn't.
docker exec "$name" node -e '
  const host = "zeta-demo.onrender.com";
  const headers = { Host: host, Origin: "https://" + host, "X-Forwarded-Proto": "https" };
  http.request("http://127.0.0.1:10000/api/auth/logout", { method: "POST", headers }, (r) => process.exit(r.statusCode === 200 ? 0 : 1)).end();
' || { echo "proxy headers ignored"; exit 1; }
# The shared password is locked: the first one can be set, but someone who knows it can't change it or turn it off.
password() {
  curl -sS -o /dev/null -w '%{http_code}' -b "$jar" -c "$jar" -X "$1" -H 'Content-Type: application/json' -d "$2" http://localhost:10000/api/auth/password
}
[ "$(password PUT '{"password":"violin ember dusk"}')" = 200 ] || { echo "first password refused"; exit 1; }
[ "$(password PUT '{"password":"copper lantern reef","currentPassword":"violin ember dusk"}')" = 403 ] || { echo "password not locked"; exit 1; }
[ "$(password DELETE '{"password":"violin ember dusk"}')" = 403 ] || { echo "login can be turned off"; exit 1; }
[ "$(docker exec "$name" stat -c %U /data/zeta.db)" = node ] || { echo "/data not handed to node"; exit 1; }
[ "$(docker exec "$name" stat -c %U /proc/1)" = node ] || { echo "not running as node"; exit 1; }
echo "Render smoke test passed"
