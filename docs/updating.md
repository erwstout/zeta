# Updating ZETA

Settings → Updates shows your version and whether a newer one is out. Press **Check now** any time, or turn on **Check daily**. Checking asks GitHub for the newest release, so GitHub sees your server's IP address. Nothing about your library is sent.

## Update by hand

In the folder with ZETA's `docker-compose.yml`:

```sh
docker compose pull
docker compose up -d
```

Your data stays in its volume, and the database is upgraded on start. When an upgrade changes the database, ZETA first writes a backup to `/data/backups`, named after the new version (for example `zeta-before-0.13.0-db9.db`, where `db9` numbers the database layout inside). It keeps the last 3 of these. If that backup can't be written, ZETA stops without changing anything and the log says why. With `docker run`, pull `ghcr.io/erwstout/zeta:latest`, then remove and re-create the container with the same options.

If your compose file pins a version (for example `ghcr.io/erwstout/zeta:0.6.2`), change it to the new one first.

## Update in Home Assistant

If you installed ZETA as a Home Assistant app, update it there: Settings → Apps → ZETA. Tick **Create backup before updating**. To go back, restore that backup in Home Assistant: it brings back the older version and its data. The rest of this page is for Docker.

## Update from Settings (Watchtower)

ZETA can't replace its own container. A small helper, [Watchtower](https://github.com/nicholas-fedor/watchtower), can: ZETA asks it to update, and it pulls the new image and restarts ZETA. Before asking, ZETA writes a backup to `/data/backups`, so you have a way back.

Add this to `docker-compose.yml` (next to the `zeta` service), and pick a long random token, for example from `openssl rand -hex 32`:

```yaml
services:
  zeta:
    image: ghcr.io/erwstout/zeta:latest
    labels:
      com.centurylinklabs.watchtower.enable: "true"
    environment:
      ZETA_WATCHTOWER_URL: http://zeta-watchtower:8080
      ZETA_WATCHTOWER_TOKEN: change-me-to-a-long-random-token
    # …the rest of your zeta service

  watchtower:
    image: nickfedor/watchtower:latest
    container_name: zeta-watchtower
    restart: unless-stopped
    # Only updates when ZETA asks, and only containers with the label above.
    command: --http-api-update --label-enable --cleanup
    environment:
      WATCHTOWER_HTTP_API_TOKEN: change-me-to-a-long-random-token
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
```

Then run `docker compose up -d`. In Settings → Updates, **Update to …** now does the whole update. The page reloads on the new version when ZETA is back, usually in a minute or two.

Good to know:

- Watchtower can control every container on the machine through the Docker socket. Don't publish its port (the example doesn't): only ZETA needs to reach it, over the compose network.
- Use the `latest` tag. With a pinned version, Watchtower has nothing newer to pull.
- If you renamed or mirrored the image, set `ZETA_IMAGE` to its name (for example `registry.local:5000/zeta`).

## Go back to the version you had

Anything you added after the upgrade isn't in the backup, so it's lost if you put one back.

1. Stop ZETA: `docker compose stop zeta`.
2. In `/data/backups`, find the `zeta-before-…` files for versions newer than the one you're going back to. Pick the one with the lowest `db` number, and if several share it, the newest by date. To list the folder while ZETA is stopped:

   ```sh
   docker compose run --rm --entrypoint ls zeta -l /data/backups
   ```

3. Put that file back, using its name in place of the one here:

   ```sh
   docker compose run --rm --entrypoint sh zeta -c "cp /data/backups/zeta-before-0.13.0-db9.db /data/zeta.db && rm -f /data/zeta.db-wal /data/zeta.db-shm"
   ```

4. Set the older version in `docker-compose.yml`, for example `image: ghcr.io/erwstout/zeta:0.12.0`, and run `docker compose up -d`.

With `docker run` instead of Compose, use `docker stop zeta` in step 1. In steps 2 and 3, replace `docker compose run --rm --entrypoint ls zeta` (or `… sh zeta`) with `docker run --rm -v zeta-data:/data --entrypoint ls ghcr.io/erwstout/zeta` (or `… sh ghcr.io/erwstout/zeta`). In step 4, `docker rm zeta` and create it again with the older version's tag.

Good to know:

- Only the last 3 of these files are kept, and versions up to 0.12.0 didn't write them. To go back further than your oldest one, put back a nightly backup (`zeta-YYYY-MM-DD.db`) from before that upgrade instead.
- If every upgrade since the older version was to a version after 0.12.0 and none left a file, the database didn't change: skip steps 2 and 3.
- Built from source? Every build has the same version, so pick by date and `db` number: the oldest file from after you last ran the older build.
