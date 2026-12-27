# Configuration

Most settings are in ZETA itself, under Settings. This page covers what you set on the server.

- [Environment variables](#environment-variables)
- [Data folder](#data-folder)
- [Login](#login)
- [Host names](#host-names)
- [Reverse proxy](#reverse-proxy)
- [Health check and logs](#health-check-and-logs)

## Environment variables

All are optional. Set them under `environment:` in `docker-compose.yml`, or with `-e` in `docker run`. In Home Assistant, use [the app's options](../deploy/home-assistant/DOCS.md#options) instead.

### Basics

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `8080` | HTTP port |
| `HOST` | `0.0.0.0` | Interface to listen on |
| `ZETA_DATA_DIR` | `/data` | Where the database, images and backups go |
| `TZ` | `Etc/UTC` | Time zone until you pick one in setup or Settings, which then wins |
| `ZETA_LOG_LEVEL` | `info` | How much to log: `debug`, `info`, `warn`, `error` or `silent` |

### Login and network

| Variable | Default | What it does |
| --- | --- | --- |
| `ZETA_RESET_LOGIN` | off | `1` removes a [forgotten password](#forgot-the-password) |
| `ZETA_LOCK_LOGIN` | off | For a ZETA you share: `1` stops people from changing the password, turning login off or logging out other devices |
| `ZETA_ALLOWED_HOSTS` | none | Extra [host names](#host-names) ZETA answers to while login is off, comma separated |
| `ZETA_TRUST_PROXY` | off | `1` reads the `X-Forwarded-*` headers of a [reverse proxy](#reverse-proxy) |
| `ZETA_TRUSTED_PROXIES` | loopback | The proxy's IPs or CIDR ranges, comma separated |
| `ZETA_CLIENT_IP_HEADER` | none | The header with the visitor's address, for [more than one proxy](#more-than-one-proxy) |

### Updating from Settings

| Variable | Default | What it does |
| --- | --- | --- |
| `ZETA_WATCHTOWER_URL` | none | Watchtower's address, e.g. `http://zeta-watchtower:8080` ([guide](updating.md#update-from-settings-watchtower)) |
| `ZETA_WATCHTOWER_TOKEN` | none | Watchtower's `WATCHTOWER_HTTP_API_TOKEN`. Needed with the URL |
| `ZETA_IMAGE` | `ghcr.io/erwstout/zeta` | The image Watchtower updates, if you mirror or rename it |

### Home Assistant sensors

Only for ZETA in Docker. As a Home Assistant app, ZETA [finds the broker itself](../deploy/home-assistant/DOCS.md#sensors).

| Variable | Default | What it does |
| --- | --- | --- |
| `ZETA_MQTT_URL` | none | The MQTT broker your Home Assistant uses, e.g. `mqtt://192.168.1.10:1883`, or `mqtts://` for TLS |
| `ZETA_MQTT_USERNAME` | none | The broker's user name, if it has a login |
| `ZETA_MQTT_PASSWORD` | none | The broker's password |

Then turn on **Sensors** in ZETA's Settings, under Home Assistant. With `mqtt://`, the login and what the sensors show cross your network unencrypted.

## Data folder

Everything ZETA keeps is in `/data`:

| Path | What |
| --- | --- |
| `zeta.db` | The database (SQLite) |
| `images/` | Art for the games in your library |
| `igdb-cache/` | Art for Discover, and up to 300 MB of screenshots |
| `backups/` | [Automatic backups](backups.md) |

Settings → About shows how much space each takes.

**Using a folder on the host:** ZETA runs as uid 1000. For `./zeta-data:/data`, give it the folder first:

```sh
sudo chown -R 1000:1000 ./zeta-data
```

Or set `user: "<uid>:<gid>"` to the folder's owner. If ZETA can't write to the folder, it stops at startup and says how to fix it.

## Login

Login is one password, set in setup or in Settings → Login. It must be at least 8 characters and hard to guess.

> [!WARNING]
> With login off, anyone on your network can open ZETA and change your library. Only do that on a network you trust.

- **How long a login lasts:** 30 days without use, and 90 days at most.
- **Devices:** Settings lists the devices that are logged in, and can log out one or all others. It shows the browser, the phone model or system, the login date and the last use, but no addresses. Only Android browsers like Chrome give the model, and only over HTTPS.
- **Wrong passwords:** 5 per 15 minutes from one address, and 30 an hour from all addresses together. A device you've logged in on before has its own count, so someone guessing can't lock it out. A new device can be locked out while the guessing goes on.
- **Changing the password** logs out and forgets every other device.
- **Storage:** the password is hashed with scrypt, and the session is an httpOnly cookie. Only ZETA's user can read the database and backups.

### Forgot the password?

1. Start ZETA with `ZETA_RESET_LOGIN=1`. Login is now off.
2. Set a new password in Settings.
3. Remove the variable.

It resets only once: restarts with the variable still set leave the new password alone.

## Host names

While login is off, ZETA only answers to local names:

- `localhost` and IP addresses
- single words, like `nas`
- names ending in `.local`, `.lan`, `.home`, `.home.arpa`, `.internal` or `.localhost`

This stops a web page from reaching ZETA by pointing its own domain at your server (DNS rebinding). To use another name, turn login on or add the name to `ZETA_ALLOWED_HOSTS`.

## Reverse proxy

ZETA serves plain HTTP. For HTTPS, put a proxy in front of it and set two variables:

```yaml
environment:
  ZETA_TRUST_PROXY: "1"
  ZETA_TRUSTED_PROXIES: 172.18.0.0/16 # the proxy's address or its Docker network
```

ZETA then uses the proxy's headers to count wrong passwords per visitor, to check the host name, and to mark its cookies Secure over HTTPS.

> [!IMPORTANT]
> Don't list your whole LAN in `ZETA_TRUSTED_PROXIES`: any device in the list can fake those headers. Without the variable, ZETA only trusts a proxy on the same machine (loopback).

**Headers:** ZETA reads the last value of each `X-Forwarded-*` header, the one your proxy added. Caddy and Traefik set them by default. For nginx, add:

```nginx
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Host $host;
proxy_set_header X-Forwarded-Proto $scheme;
```

### More than one proxy

With two proxies (e.g. Cloudflare, then Caddy), the last address is the other proxy's, so all its visitors share one login limit. Set `ZETA_CLIENT_IP_HEADER` to the header that has the visitor's own address, such as `CF-Connecting-IP`.

Only use a header visitors can't set themselves. Cloudflare sets that one, but anyone who can reach your proxy without going through Cloudflare could fake it.

## Health check and logs

- `GET /api/health` answers with the status and version. The Docker image already checks it.
- Logs are JSON lines ([pino](https://getpino.io)). `debug` adds every API request, every IGDB call and what art a game has.
