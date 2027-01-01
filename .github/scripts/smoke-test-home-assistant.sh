#!/usr/bin/env bash
# Builds the Home Assistant app on top of a local ZETA image and runs it the way
# Home Assistant does: /data owned by root, options in /data/options.json.
# Usage: smoke-test-home-assistant.sh <image>
set -euo pipefail
image=$1
app=$(dirname "$0")/../../deploy/home-assistant
data=$(mktemp -d)
name=zeta-ha-smoke

# The Dockerfile asks for the published image by version: tag the local one as that.
docker tag "$image" ghcr.io/erwstout/zeta:ha-smoke
# --builder default: only that builder sees local images.
docker buildx build --builder default --load --quiet --build-arg BUILD_VERSION=ha-smoke -t zeta:home-assistant "$app"

cleanup() {
  docker logs "$name" || true
  docker rm -f "$name" "$name-broker" "$name-supervisor" >/dev/null || true
  docker network rm "$name" >/dev/null || true
  sudo rm -rf "$data"
}
trap cleanup EXIT

# The addresses Home Assistant uses: ZETA only trusts its Supervisor at 172.30.32.2.
docker network create --subnet 172.30.32.0/23 --ip-range 172.30.33.0/24 --gateway 172.30.32.1 "$name" >/dev/null
# The Mosquitto app, with a login like the one Home Assistant makes up.
docker run -d --name "$name-broker" --network "$name" --network-alias core-mosquitto eclipse-mosquitto:2 sh -c '
  mosquitto_passwd -b -c /tmp/logins addons s3cret && chown mosquitto /tmp/logins
  printf "listener 1883\npassword_file /tmp/logins\n" > /tmp/mosquitto.conf
  exec mosquitto -c /tmp/mosquitto.conf' >/dev/null
# The answers of Home Assistant's Supervisor that run.mjs asks for.
docker run -d --name "$name-supervisor" --network "$name" --ip 172.30.32.2 --network-alias supervisor --user root --entrypoint node zeta:home-assistant -e '
  http.createServer((req, res) => {
    const data = {
      "/services/mqtt": { host: "core-mosquitto", port: 1883, ssl: false, username: "addons", password: "s3cret" },
      "/addons/self/info": { network: { "8080/tcp": 9382 } },
      "/info": { hostname: "homeassistant" },
    }[req.headers.authorization === "Bearer smoke-token" && req.url];
    res.statusCode = data ? 200 : 403;
    res.end(JSON.stringify(data ? { result: "ok", data } : { result: "error" }));
  }).listen(80)' >/dev/null

start() { # <options.json contents>
  sudo tee "$data/options.json" <<< "$1" >/dev/null
  sudo chmod 600 "$data/options.json"
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker run -d --init --name "$name" --network "$name" --network-alias zeta -e SUPERVISOR_TOKEN=smoke-token -p 9382:8080 -e TZ=America/Chicago -v "$data:/data" zeta:home-assistant >/dev/null
  for _ in $(seq 1 30); do
    curl -fsS http://localhost:9382/api/health 2>/dev/null && echo && return
    sleep 1
  done
  echo "ZETA didn't start"
  exit 1
}
login_cookie() {
  curl -fsS -o /dev/null -c - -X POST -H 'Content-Type: application/json' -d '{"password":"violin ember dusk"}' http://localhost:9382/api/auth/login |
    awk '$6 == "zeta_session" { print $6 "=" $7 }'
}
fail() { echo "$1"; exit 1; }
node_ids=$(docker run --rm --entrypoint stat zeta:home-assistant -c %u:%g /home/node)
expect_node_owner() { [ -z "$(sudo find "$data/zeta" \( ! -uid "${node_ids%:*}" -o ! -gid "${node_ids#*:}" \) -print -quit)" ] || fail "$1: not all files belong to node"; }

sudo chown root:root "$data" && sudo chmod 755 "$data"
start '{"allowed_hosts": ["zeta.example.com"], "log_level": "info", "reset_login": false}'
expect_node_owner "first start"
# With --init, ZETA is the child of process 1. No root ids and no extra groups may be left.
status=$(docker exec "$name" sh -c 'cat /proc/$(cat /proc/1/task/1/children | cut -d" " -f1)/status')
for want in 'Uid:	1000	1000	1000	1000' 'Gid:	1000	1000	1000	1000' 'Groups:	1000 *' 'CapEff:	0000000000000000'; do
  grep -qx "$want" <<< "$status" || fail "ZETA kept root rights: no '$want'"
done
grep -q '"method":"home-assistant"' <<< "$(curl -fsS http://localhost:9382/api/updates)" || fail "updates don't point to Home Assistant"

# Images from before the sensors don't have them, and must start all the same.
if [ "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:9382/api/sensors)" = 200 ]; then
  curl -fsS -X PUT -H 'Content-Type: application/json' -d '{"enabled":true}' http://localhost:9382/api/sensors/enabled
  echo
  topics=$(docker exec "$name-broker" mosquitto_sub -u addons -P s3cret -t 'homeassistant/#' -t 'zeta/#' -F '%t %p' -C 3 -W 15) || fail "no sensors on the broker: $topics"
  grep -q '/state {"playing":"Nothing"' <<< "$topics" || fail "the sensors don't show the library: $topics"
  # The start script takes the key to Home Assistant away from ZETA.
  if docker logs "$name" 2>&1 | grep -qE 'smoke-token|s3cret'; then fail "a secret is in the log"; fi
else
  echo "No sensors in this image: skipped"
fi

# Opened through Home Assistant: its login can be enough, but only when the Supervisor says so.
ingress() { # <container that asks> <path> [<method> <JSON body> [<cookie>]]. Answers the status, the cookie it set and the body.
  docker exec "$1" node -e '
    const [path, method = "GET", body, cookie = ""] = process.argv.slice(1);
    const headers = { "X-Ingress-Path": "/api/hassio_ingress/smoke", "Content-Type": "application/json", cookie };
    fetch(`http://zeta:8080${path}`, { method, body, headers })
      .then(async (res) => console.log(res.status, res.headers.getSetCookie().map((c) => c.split(";")[0]).join(), await res.text()))' "${@:2}"
}
if grep -q '"homeAssistant":true' <<< "$(ingress "$name-supervisor" /api/auth)"; then
  grep -q '"ownAddress":"http://homeassistant.local:9382"' <<< "$(ingress "$name-supervisor" /api/auth)" || fail "ZETA doesn't know its own address"
  curl -fsS -X PUT -H 'Content-Type: application/json' -d '{"password":"violin ember dusk"}' http://localhost:9382/api/auth/password
  echo
  grep -q '^401 ' <<< "$(ingress "$name-supervisor" /api/settings)" || fail "ZETA doesn't ask for its password in Home Assistant"
  cookie=$(ingress "$name-supervisor" /api/auth/login POST '{"password":"violin ember dusk"}' | cut -d' ' -f2)
  grep -q '^200 ' <<< "$(ingress "$name-supervisor" /api/auth/home-assistant PUT '{"skipPassword":true}' "$cookie")" || fail "can't log in through Home Assistant"
  grep -q '^200 ' <<< "$(ingress "$name-supervisor" /api/settings)" || fail "the password isn't skipped in Home Assistant"
  grep -q '^401 ' <<< "$(ingress "$name" /api/settings)" || fail "another sender got in as Home Assistant"
  [ "$(curl -s -o /dev/null -w '%{http_code}' -H 'X-Ingress-Path: /api/hassio_ingress/smoke' http://localhost:9382/api/settings)" = 401 ] || fail "ZETA's port got in as Home Assistant"
  grep -q 'src="/api/hassio_ingress/smoke/assets/' <<< "$(ingress "$name-supervisor" /library)" || fail "the page isn't under Home Assistant's path"
  curl -fsS -X DELETE -H 'Content-Type: application/json' -H "Cookie: $(login_cookie)" -d '{"password":"violin ember dusk"}' http://localhost:9382/api/auth/password
  echo
else
  echo "No ingress in this image: skipped"
fi

host_status() { curl -s -o /dev/null -w '%{http_code}' -H "Host: $1" http://localhost:9382/api/settings; }
[ "$(host_status zeta.example.com)" = 200 ] || fail "allowed_hosts didn't reach ZETA"
[ "$(host_status other.example.com)" = 421 ] || fail "ZETA answers to any host name"

# A restored backup comes back owned by root. A link in it must not hand over
# what it points at (/app belongs to root in the image).
docker stop "$name" >/dev/null
sudo ln -s /app "$data/zeta/link"
sudo chown -hR root:root "$data"
start '{"allowed_hosts": [], "log_level": "warn", "reset_login": true}'
[ "$(docker exec "$name" stat -c %u /app /app/run.mjs | sort -u)" = 0 ] || fail "the chown followed a link out of the data folder"
expect_node_owner "after a restore"
grep -q 'turn off Reset login' <<< "$(docker logs "$name" 2>&1)" || fail "reset_login didn't reach ZETA, or its message is wrong"
echo "Home Assistant smoke test passed"
