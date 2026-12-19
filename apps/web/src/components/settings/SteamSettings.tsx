import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SteamStatus } from "@zeta/shared";
import { Banner, Button, SectionHeader, SettingRow, Switch, TextInput } from "@zeta/ui";
import { useState } from "react";
import { api, keys, read, steamQuery } from "../../lib/api.ts";
import { Field } from "../Field.tsx";

const PRIVACY =
  "Turning this on sends your Steam key and SteamID to Steam when you import, so Steam sees that request. Nothing else leaves this server.";

/** Steam library import: off by default, a privacy warning before it turns on, then my own key + SteamID. */
export function SteamSettings() {
  const qc = useQueryClient();
  const status = useQuery(steamQuery());
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState(false);
  const done = (s: SteamStatus) => {
    qc.setQueryData(keys.steam, s);
    setConfirming(false);
  };
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => read<SteamStatus>(api.steam.enabled.$put({ json: { enabled } })),
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: () => read<SteamStatus>(api.steam.key.$delete()), onSuccess: done });

  const s = status.data;
  const showForm = s?.enabled && (editing || !s.configured);

  return (
    <section className="flex flex-col gap-3">
      <SectionHeader title="Steam" />
      <div className="flex flex-col divide-y divide-line rounded-xl bg-surface px-4">
        <SettingRow
          title="Steam import"
          hint={
            s?.enabled
              ? "Imports your owned games and playtime from Steam. Turning it off also removes your saved key."
              : "Off by default. Imports your owned games and playtime from Steam."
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
                <Button size="sm" onClick={() => setConfirming(false)}>Cancel</Button>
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
                  <Button size="sm" onClick={() => setEditing(true)}>Change</Button>
                  <Button size="sm" disabled={remove.isPending} onClick={() => remove.mutate()}>Remove</Button>
                </div>
              ) : undefined
            }
          />
        )}
        {showForm && <SteamKeyForm onSaved={() => setEditing(false)} onCancel={editing ? () => setEditing(false) : undefined} />}
      </div>
      {(toggle.isError || remove.isError) && <Banner tone="warn">{(toggle.error ?? remove.error)?.message}</Banner>}
    </section>
  );
}

function SteamKeyForm({ onSaved, onCancel }: { onSaved: () => void; onCancel?: () => void }) {
  const qc = useQueryClient();
  const [apiKey, setApiKey] = useState("");
  const [steamId, setSteamId] = useState("");
  const save = useMutation({
    mutationFn: () => read<SteamStatus>(api.steam.key.$put({ json: { apiKey: apiKey.trim(), steamId: steamId.trim() } })),
    onSuccess: (s) => {
      qc.setQueryData(keys.steam, s);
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
        Get a key at steamcommunity.com/dev/apikey. Your SteamID64 is the 17-digit number in your profile link. In Steam's
        privacy settings, set Game details to Public. ZETA checks both with Steam before saving.
      </p>
      <Field label="Steam Web API key">
        <TextInput type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off" required />
      </Field>
      <Field label="SteamID64">
        <TextInput value={steamId} onChange={(e) => setSteamId(e.target.value)} inputMode="numeric" autoComplete="off" spellCheck={false} required />
      </Field>
      {save.isError && <Banner tone="warn" title="Not saved">{save.error.message}</Banner>}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" size="sm" disabled={!apiKey.trim() || !steamId.trim() || save.isPending}>
          {save.isPending ? "Checking…" : "Save"}
        </Button>
        {onCancel && <Button type="button" size="sm" onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}
