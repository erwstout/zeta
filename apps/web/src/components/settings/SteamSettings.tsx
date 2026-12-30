import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { STEAM_SYNC_HOURS, type SteamAutoImportStatus, type SteamStatus } from "@zeta/shared";
import { Link } from "@tanstack/react-router";
import { Banner, Button, SettingRow, TextInput } from "@zeta/ui";
import { useState } from "react";
import { api, invalidateLibrary, invalidateOwned, keys, read, steamQuery, writeAnswer } from "../../lib/api.ts";
import { formatDate, formatDateTime, plural } from "../../lib/format.ts";
import { usePlayLogChanged } from "../../lib/sessions.ts";
import { useLateError } from "../../lib/useLateError.ts";
import { useReturnFocus } from "../../lib/useReturnFocus.ts";
import { useSaveError } from "../../lib/useSaveError.ts";
import { ErrorBanner } from "../ErrorBanner.tsx";
import { Field } from "../Field.tsx";
import { FormButtons } from "../FormButtons.tsx";
import { PartFailed } from "../QueryView.tsx";
import { Rows, Section } from "../Section.tsx";
import { SwitchRow } from "../SwitchRow.tsx";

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
  const done = async (s: SteamStatus) => {
    await writeAnswer(qc, steamQuery(), s);
    // Turning Steam off or removing the key also stops sync and auto-import, so its hours no longer count.
    void invalidateLibrary(qc);
    setConfirming(false);
  };
  const onError = useLateError("Couldn't change Steam import");
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => read(api.steam.enabled.$put({ json: { enabled } })),
    onSuccess: done,
    onError,
  });
  const remove = useMutation({ mutationFn: () => read(api.steam.key.$delete()), onSuccess: done, onError });
  const error = useSaveError(toggle, remove);

  const s = status.data;
  const showForm = s?.enabled && (editing || !s.configured);

  return (
    <Section title="Steam">
      <Rows>
        <SwitchRow
          title="Steam import"
          hint={
            s?.enabled
              ? "Lets you import your owned games and playtime from Steam. Turning it off also removes your saved key."
              : "Off by default. Lets you import your owned games and playtime from Steam."
          }
          checked={(s?.enabled ?? false) || confirming}
          disabled={!s || toggle.isPending}
          // Turning on asks first; turning off is immediate.
          onChange={(on) => {
            setConfirming(on);
            if (!on) toggle.mutate(false);
          }}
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
        {s?.enabled && s.configured && <SteamCheckRows status={s} />}
      </Rows>
      <PartFailed title="Couldn't load this section" query={status} />
      <ErrorBanner error={error} />
    </Section>
  );
}

/** After a check of my Steam library: new hours and sessions, maybe new statuses, and with auto-import new games. */
function useSteamChecked() {
  const qc = useQueryClient();
  const playLogChanged = usePlayLogChanged();
  return async (s: SteamStatus) => {
    await writeAnswer(qc, steamQuery(), s);
    void playLogChanged();
    if (!s.autoImport.enabled) return;
    void invalidateOwned(qc);
    void qc.invalidateQueries({ queryKey: keys.imports, exact: true });
  };
}

/** What runs every few hours: playtime sync and auto-import, each with its own switch, what they last did, and "Sync now" for both. */
function SteamCheckRows({ status: { sync, autoImport } }: { status: SteamStatus }) {
  const done = useSteamChecked();
  const onError = useLateError("Steam sync failed");
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => read(api.steam.sync.$put({ json: { enabled } })),
    onSuccess: done,
    onError,
  });
  const toggleAutoImport = useMutation({
    mutationFn: (enabled: boolean) => read(api.steam["auto-import"].$put({ json: { enabled } })),
    onSuccess: done,
    onError,
  });
  const run = useMutation({ mutationFn: () => read(api.steam.sync.$post()), onSuccess: done, onError });
  const failed = useSaveError(toggle, toggleAutoImport, run);
  const busy = toggle.isPending || toggleAutoImport.isPending;
  const { moved } = sync;
  const { added, review } = autoImport;
  // Both are ISO times in UTC, so the later one sorts last.
  const last = [sync.syncedAt, autoImport.checkedAt]
    .filter((at) => at !== null)
    .sort()
    .at(-1);
  // Both fail with the same words when Steam itself doesn't answer.
  const errors = failed ? [failed.message] : [...new Set([sync.error, autoImport.error].filter((e) => e !== null))];

  return (
    <>
      <SwitchRow
        title="Sync playtime"
        hint={`${sync.enabled ? "" : "Off by default. "}Counts your Steam hours as playtime for games you have, logs new play by day, and moves a backlog, paused or wishlist game to Playing when you play it. It never adds games. ${SYNC_PRIVACY}`}
        checked={toggle.isPending ? toggle.variables : sync.enabled}
        disabled={busy}
        onChange={(on) => toggle.mutate(on)}
      />
      <SwitchRow
        title="Auto-import new games"
        hint={`${autoImport.enabled ? "" : "Off by default. "}Adds games that join your Steam library from now on to your backlog. For the ones you already own, use Import library. Unsure matches wait for your review, and games you delete or skip stay out. ${SYNC_PRIVACY}`}
        checked={toggleAutoImport.isPending ? toggleAutoImport.variables : autoImport.enabled}
        disabled={busy}
        onChange={(on) => toggleAutoImport.mutate(on)}
      />
      {review && <ReviewRow review={review} />}
      {(sync.enabled || autoImport.enabled) && (
        <SettingRow
          title="Last sync"
          hint={
            <>
              {last ? `${formatDateTime(last)}.` : "Not synced yet."}
              {moved && (
                <span className="block">
                  Moved to Playing on {formatDate(moved.at)}: {someTitles(moved.titles)}.
                </span>
              )}
              {added && (
                <span className="block">
                  Added on {formatDate(added.at)}: {someTitles(added.titles)}.
                </span>
              )}
            </>
          }
          trailing={
            <Button size="sm" icon="refresh" disabled={run.isPending || busy} onClick={() => run.mutate()}>
              {run.isPending ? "Syncing…" : "Sync now"}
            </Button>
          }
        />
      )}
      {errors.length > 0 && (
        <div className="py-4">
          <Banner tone="warn" title="Steam sync failed">
            {errors.map((e) => (
              <p key={e}>{e}</p>
            ))}
          </Banner>
        </div>
      )}
    </>
  );
}

/** Leads to the new games auto-import wasn't sure about. */
function ReviewRow({ review: { games, jobId } }: { review: NonNullable<SteamAutoImportStatus["review"]> }) {
  return (
    <SettingRow
      title={`${plural(games, "new game needs", "new games need")} a look`}
      hint="No sure match was found, so nothing was added yet."
      trailing={
        <Button size="sm" asChild>
          {jobId === null ? (
            <Link to="/import">Review</Link>
          ) : (
            <Link to="/import/$jobId" params={{ jobId: String(jobId) }}>
              Review
            </Link>
          )}
        </Button>
      }
    />
  );
}

/** Titles named in the "Moved" and "Added" lines; the rest are counted. */
const MAX_TITLES = 3;

const someTitles = (titles: string[]) =>
  titles.length > MAX_TITLES ? `${titles.slice(0, MAX_TITLES).join(", ")} and ${plural(titles.length - MAX_TITLES, "more", "more")}` : titles.join(", ");

function SteamKeyForm({ onSaved, onCancel }: { onSaved: () => void; onCancel?: () => void }) {
  const checked = useSteamChecked();
  const [apiKey, setApiKey] = useState("");
  const [steamId, setSteamId] = useState("");
  const save = useMutation({
    mutationFn: () => read(api.steam.key.$put({ json: { apiKey: apiKey.trim(), steamId: steamId.trim() } })),
    onSuccess: async (s) => {
      // With sync or auto-import on, saving a key checks the library too.
      await checked(s);
      setApiKey("");
      onSaved();
    },
    onError: useLateError("Steam key not saved"),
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
      <ErrorBanner title="Not saved" error={save.error} />
      <FormButtons label={save.isPending ? "Checking…" : "Save"} disabled={!apiKey.trim() || !steamId.trim() || save.isPending} onCancel={onCancel} />
    </form>
  );
}
