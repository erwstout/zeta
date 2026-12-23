import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { STEAM_SYNC_HOURS, type SteamStatus, type SteamSyncStatus } from "@zeta/shared";
import { Link } from "@tanstack/react-router";
import { Banner, Button, SettingRow, Switch, TextInput } from "@zeta/ui";
import { useState } from "react";
import { api, invalidateLibrary, keys, read, steamQuery } from "../../lib/api.ts";
import { formatDate, formatDateTime, plural } from "../../lib/format.ts";
import { usePlayLogChanged } from "../../lib/sessions.ts";
import { useReturnFocus } from "../../lib/useReturnFocus.ts";
import { Field } from "../Field.tsx";
import { PartFailed } from "../QueryView.tsx";
import { Rows, Section } from "../Section.tsx";

const PRIVACY =
  "Turning this on sends your Steam key and SteamID to Steam when you save them or import, so Steam sees that request. Nothing else leaves this server.";

const SYNC_PRIVACY = `Steam then sees a request every ${STEAM_SYNC_HOURS} hours.`;

/** Steam library import: off by default, a privacy warning before it turns on, then my own key + SteamID. */
export function SteamSettings() {
  const qc = useQueryClient();
  const status = useQuery(steamQuery());
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState(false);
  const change = useReturnFocus(editing);
  const done = (s: SteamStatus) => {
    qc.setQueryData(keys.steam, s);
    // Turning Steam off or removing the key also stops sync, so its hours no longer count.
    void invalidateLibrary(qc);
    setConfirming(false);
  };
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => read(api.steam.enabled.$put({ json: { enabled } })),
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: () => read(api.steam.key.$delete()), onSuccess: done });

  const s = status.data;
  const showForm = s?.enabled && (editing || !s.configured);

  return (
    <Section title="Steam">
      <Rows>
        <SettingRow
          title="Steam import"
          hint={
            s?.enabled
              ? "Lets you import your owned games and playtime from Steam. Turning it off also removes your saved key."
              : "Off by default. Lets you import your owned games and playtime from Steam."
          }
          trailing={({ labelId, hintId }) => (
            <Switch
              aria-labelledby={labelId}
              aria-describedby={hintId}
              checked={(s?.enabled ?? false) || confirming}
              disabled={!s || toggle.isPending}
              // Turning on asks first; turning off is immediate.
              onCheckedChange={(on) => {
                setConfirming(on);
                if (!on) toggle.mutate(false);
              }}
            />
          )}
        />
        {confirming && !s?.enabled && (
          <div className="py-4">
            <Banner tone="warn" title="Privacy is slightly reduced">
              <p>{PRIVACY}</p>
              <div className="mt-3 flex gap-2">
                <Button size="sm" variant="primary" disabled={toggle.isPending} onClick={() => toggle.mutate(true)}>
                  Turn on
                </Button>
                <Button size="sm" onClick={() => setConfirming(false)}>
                  Cancel
                </Button>
              </div>
            </Banner>
          </div>
        )}
        {s?.enabled && (
          <SettingRow
            title="Steam key"
            hint={s.configured ? `Saved for SteamID ${s.steamId}.` : "Not set. You need a Steam Web API key and your SteamID64."}
            trailing={
              s.configured && !editing ? (
                <div className="flex gap-2">
                  <Button ref={change} size="sm" onClick={() => setEditing(true)}>
                    Change
                  </Button>
                  <Button size="sm" disabled={remove.isPending} onClick={() => remove.mutate()}>
                    Remove
                  </Button>
                </div>
              ) : undefined
            }
          />
        )}
        {showForm && <SteamKeyForm onSaved={() => setEditing(false)} onCancel={editing ? () => setEditing(false) : undefined} />}
        {s?.enabled && s.configured && (
          <SettingRow
            title="Steam library"
            hint="Saving a key adds no games. Import them here: you review every match first."
            trailing={
              <Button size="sm" icon="import" asChild>
                <Link to="/import">Import library</Link>
              </Button>
            }
          />
        )}
        {s?.enabled && s.configured && <SteamSyncRows sync={s.sync} />}
      </Rows>
      <PartFailed title="Couldn't load this section" query={status} />
      {(toggle.isError || remove.isError) && <Banner tone="warn">{(toggle.error ?? remove.error)?.message}</Banner>}
    </Section>
  );
}

/** The scheduled playtime sync: its own switch, what it last did, and "Sync now". */
function SteamSyncRows({ sync }: { sync: SteamSyncStatus }) {
  const qc = useQueryClient();
  const playLogChanged = usePlayLogChanged();
  const done = (s: SteamStatus) => {
    qc.setQueryData(keys.steam, s);
    // New hours and sessions, and maybe new statuses.
    void playLogChanged();
  };
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => read(api.steam.sync.$put({ json: { enabled } })),
    onSuccess: done,
  });
  const run = useMutation({ mutationFn: () => read(api.steam.sync.$post()), onSuccess: done });
  const failed = toggle.error ?? run.error;
  const { moved } = sync;

  return (
    <>
      <SettingRow
        title="Sync playtime"
        hint={`${sync.enabled ? "" : "Off by default. "}Counts your Steam hours as playtime for games you have, logs new play by day, and moves a backlog, paused or wishlist game to Playing when you play it. It never adds games. ${SYNC_PRIVACY}`}
        trailing={({ labelId, hintId }) => (
          <Switch
            aria-labelledby={labelId}
            aria-describedby={hintId}
            checked={toggle.isPending ? toggle.variables : sync.enabled}
            disabled={toggle.isPending}
            // Each clears the other's error, so an old one doesn't outlive its cause.
            onCheckedChange={(on) => {
              run.reset();
              toggle.mutate(on);
            }}
          />
        )}
      />
      {sync.enabled && (
        <SettingRow
          title="Last sync"
          hint={
            <>
              {sync.syncedAt ? `${formatDateTime(sync.syncedAt)}.` : "Not synced yet."}
              {moved && (
                <span className="block">
                  Moved to Playing on {formatDate(moved.at)}: {movedTitles(moved.titles)}.
                </span>
              )}
            </>
          }
          trailing={
            <Button
              size="sm"
              icon="refresh"
              disabled={run.isPending || toggle.isPending}
              onClick={() => {
                toggle.reset();
                run.mutate();
              }}
            >
              {run.isPending ? "Syncing…" : "Sync now"}
            </Button>
          }
        />
      )}
      {(failed || (sync.enabled && sync.error)) && (
        <div className="py-4">
          <Banner tone="warn" title="Steam sync failed">
            {failed?.message ?? sync.error}
          </Banner>
        </div>
      )}
    </>
  );
}

/** Titles named in the "moved" line; the rest are counted. */
const MAX_TITLES = 3;

const movedTitles = (titles: string[]) =>
  titles.length > MAX_TITLES ? `${titles.slice(0, MAX_TITLES).join(", ")} and ${plural(titles.length - MAX_TITLES, "more", "more")}` : titles.join(", ");

function SteamKeyForm({ onSaved, onCancel }: { onSaved: () => void; onCancel?: () => void }) {
  const qc = useQueryClient();
  const playLogChanged = usePlayLogChanged();
  const [apiKey, setApiKey] = useState("");
  const [steamId, setSteamId] = useState("");
  const save = useMutation({
    mutationFn: () => read(api.steam.key.$put({ json: { apiKey: apiKey.trim(), steamId: steamId.trim() } })),
    onSuccess: (s) => {
      qc.setQueryData(keys.steam, s);
      // With sync on, saving a key syncs too.
      if (s.sync.enabled) void playLogChanged();
      setApiKey("");
      onSaved();
    },
  });
  return (
    <form
      className="flex flex-col gap-3 py-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <p className="text-small text-muted">
        Get a key at steamcommunity.com/dev/apikey. Your SteamID64 is the 17-digit number in your profile link. ZETA checks both with Steam before saving.
      </p>
      <p className="text-small text-muted">
        Use a key from the same Steam account as the SteamID. If no games or hours show up, set Game details to Public in Steam's privacy settings.
      </p>
      <Field label="Steam Web API key">
        {/* With a Cancel, I just opened the form with a button: start typing. */}
        <TextInput autoFocus={!!onCancel} type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off" required />
      </Field>
      <Field label="SteamID64">
        <TextInput value={steamId} onChange={(e) => setSteamId(e.target.value)} inputMode="numeric" autoComplete="off" spellCheck={false} required />
      </Field>
      {save.isError && (
        <Banner tone="warn" title="Not saved">
          {save.error.message}
        </Banner>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" size="sm" disabled={!apiKey.trim() || !steamId.trim() || save.isPending}>
          {save.isPending ? "Checking…" : "Save"}
        </Button>
        {onCancel && (
          <Button type="button" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
