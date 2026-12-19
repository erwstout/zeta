import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LookupStatus } from "@zeta/shared";
import { Banner, Button, SectionHeader, SettingRow, Switch, TextInput } from "@zeta/ui";
import { useState } from "react";
import { api, keys, lookupsQuery, read } from "../lib/api.ts";
import { Field } from "./Field.tsx";

/**
 * IGDB key (a free Twitch app) and the lookups switch. The secret is sent
 * once and never shown again. Full Settings come in milestone 5.
 */
export function GameDatabaseSettings() {
  const qc = useQueryClient();
  const status = useQuery(lookupsQuery());
  const [editing, setEditing] = useState(false);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const done = (s: LookupStatus) => {
    qc.setQueryData(keys.lookups, s);
    void qc.invalidateQueries({ queryKey: ["lookups", "search"] });
  };
  const save = useMutation({
    mutationFn: () => read<LookupStatus>(api.lookups.igdb.$put({ json: { clientId: clientId.trim(), clientSecret: clientSecret.trim() } })),
    onSuccess: (s) => {
      done(s);
      setEditing(false);
      setClientSecret("");
    },
  });
  const remove = useMutation({ mutationFn: () => read<LookupStatus>(api.lookups.igdb.$delete()), onSuccess: done });
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => read<LookupStatus>(api.lookups.enabled.$put({ json: { enabled } })),
    onSuccess: done,
  });

  const s = status.data;
  const showForm = editing || (s && !s.configured);

  return (
    <section className="flex flex-col gap-3">
      <SectionHeader title="Game database" />
      <div className="flex flex-col divide-y divide-line rounded-xl bg-surface px-4">
        <SettingRow
          title="Game lookups"
          hint="Search IGDB for games, art and time to beat. Off = fully offline: add games by hand."
          trailing={({ labelId, hintId }) => (
            <Switch
              aria-labelledby={labelId}
              aria-describedby={hintId}
              checked={s?.enabled ?? true}
              disabled={!s || toggle.isPending}
              onCheckedChange={(on) => toggle.mutate(on)}
            />
          )}
        />
        <SettingRow
          title="IGDB key"
          hint={s?.configured ? "Saved. Searches run on this server, never in your browser." : "Not set. Create a free Twitch app to get one."}
          trailing={
            s?.configured && !editing ? (
              <div className="flex gap-2">
                <Button size="sm" onClick={() => setEditing(true)}>Change</Button>
                <Button size="sm" disabled={remove.isPending} onClick={() => remove.mutate()}>Remove</Button>
              </div>
            ) : undefined
          }
        />
        {showForm && (
          <form
            className="flex flex-col gap-3 py-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <p className="text-small text-muted">
              At dev.twitch.tv, register an application (any name, redirect URL http://localhost), then copy its Client ID
              and a new Client Secret here. ZETA checks the key with Twitch before saving it.
            </p>
            <Field label="Client ID">
              <TextInput value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" spellCheck={false} required />
            </Field>
            <Field label="Client secret">
              <TextInput type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} autoComplete="off" required />
            </Field>
            {save.isError && <Banner tone="warn" title="Key not saved">{save.error.message}</Banner>}
            <div className="flex gap-2">
              <Button type="submit" variant="primary" size="sm" disabled={!clientId.trim() || !clientSecret.trim() || save.isPending}>
                {save.isPending ? "Checking…" : "Save key"}
              </Button>
              {editing && <Button type="button" size="sm" onClick={() => setEditing(false)}>Cancel</Button>}
            </div>
          </form>
        )}
      </div>
      {(toggle.isError || remove.isError) && <Banner tone="warn">{(toggle.error ?? remove.error)?.message}</Banner>}
    </section>
  );
}
