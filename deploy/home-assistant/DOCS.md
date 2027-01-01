# ZETA

## Start

ZETA needs Home Assistant 2026.12 or newer.

1. Press **Start**, then **Open web UI**.
2. Follow ZETA's setup.

There are two ways to open ZETA:

### In Home Assistant

**Open web UI** shows ZETA inside Home Assistant. Turn on **Show in sidebar** on the app's page to keep it one tap away. This works wherever you can open Home Assistant, also away from home through Home Assistant Cloud or your own domain.

Only Home Assistant users who are administrators can open it. Set a password in ZETA to have it asked here too. Each device then stays logged in for 90 days, or 30 without use. To skip it here, turn on **Skip the password in Home Assistant** in ZETA's Settings: every administrator can then see and change your whole library.

### At its own address

ZETA is also at `http://<your Home Assistant address>:9382`, on your home network. Bookmark it, or add it to your phone's home screen. If another app already uses port 9382, change it on the **Configuration** tab under **Network**.

From inside Home Assistant, **Open in your browser** in ZETA's Settings takes you to this address. It only works while you're on your home network.

Set a password in ZETA: without one, anyone on your network can open it here. ZETA keeps this login apart from the one inside Home Assistant.

If ZETA says it doesn't answer to a name (such as `homeassistant.fritz.box`), open it by IP address or `homeassistant.local`, or add the name to **Allowed host names** below. This only matters while ZETA's login is off.

## Sensors

ZETA can show these in Home Assistant, for dashboards and automations:

- **Now playing**: the game you played or started last, with its cover, platforms and progress
- **Played this week**: hours over the last 7 days
- **Backlog** and **Finished this year**
- **Up next**, with the first 5 games
- **Last played**

To set them up:

1. Install the **Mosquitto broker** app and start it. Add the MQTT integration that Home Assistant offers under Settings → Devices & services.
2. Restart ZETA, so it picks up the broker.
3. In ZETA, open Settings and turn on **Sensors** under Home Assistant.

A device named ZETA appears under the MQTT integration. ZETA only sends: Home Assistant can't change your library. Anyone who can see your Home Assistant can see these sensors, even with ZETA's login on, and Home Assistant keeps its own history of them.

To show them on a dashboard, install [ZETA's cards](https://github.com/erwstout/zeta-ha-cards) from HACS: one for the game you're playing and one for your backlog stats.

Turning **Sensors** off removes the device. Do that before you uninstall ZETA, or it stays behind as unavailable.

## Options

- **Allowed host names**: other names you open ZETA on while its login is off.
- **Log level**: how much ZETA writes to the **Log** tab.
- **Reset login**: for a forgotten password. Turn it on, save and restart ZETA. Set a new password in ZETA's Settings, then turn it off again.

## Backups

Home Assistant's backups include your whole ZETA library: the database, art and ZETA's own nightly copies. ZETA stops for a moment while one is made, and each one also holds a copy of the app itself (roughly 100 MB) and the art Discover has downloaded. They also hold your password hash and any IGDB or Steam keys, so keep them private.

Uninstalling ZETA can delete its data. Make a backup first, or use Settings → Export in ZETA.

## Updates

Home Assistant shows new versions of ZETA on its own, usually within a few hours of a release. Tick **Create backup before updating** so you have a way back: restoring that backup brings back the older version and its data.

## Help

Questions and bugs: <https://github.com/erwstout/zeta/issues>
