# Backups and export

| | Backup | Export |
| --- | --- | --- |
| **What** | A full copy of the database | Your library, play log and settings as one JSON file |
| **When** | Every night, or press **Back up now** | When you press **Download** |
| **Password hash and keys** | Included: keep it private | Left out |
| **Art and uploaded covers** | Not included | Not included |
| **Can ZETA restore it?** | Yes | No, it's for using your data elsewhere |

Both are in Settings → Import, export and backup.

In Home Assistant, its own backups include all of ZETA: see [the app's guide](../deploy/home-assistant/DOCS.md#backups).

## Where backups are

In `/data/backups`:

- `zeta-YYYY-MM-DD.db`: made every night at 3:00 in your time zone. ZETA keeps the last 7.
- `zeta-before-<version>-db<number>.db`: made before an update changes the database. ZETA keeps the last 3.

They are on the same disk as ZETA. For a copy that survives a broken disk, or to move ZETA to another machine, stop ZETA and copy the whole data folder. That includes your art.

## Restore a nightly backup

Anything you added after the backup is lost.

1. Stop ZETA:

   ```sh
   docker compose stop zeta
   ```

2. Find the backup you want:

   ```sh
   docker compose run --rm --entrypoint ls zeta -l /data/backups
   ```

3. Put it back, using its name in place of the one here:

   ```sh
   docker compose run --rm --entrypoint sh zeta -c "cp /data/backups/zeta-2026-01-31.db /data/zeta.db && rm -f /data/zeta.db-wal /data/zeta.db-shm"
   ```

4. Start ZETA:

   ```sh
   docker compose up -d
   ```

With `docker run` instead of Compose, change the commands as [the update guide shows](updating.md#go-back-to-the-version-you-had).

To undo an update, follow [Go back to the version you had](updating.md#go-back-to-the-version-you-had) instead.
