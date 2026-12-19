import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LookupStatus } from "@zeta/shared";
import { Banner, Button, SectionHeader, SettingRow, Switch } from "@zeta/ui";
import { useState } from "react";
import { api, keys, lookupsQuery, read } from "../lib/api.ts";
import { IgdbKeyForm } from "./IgdbKeyForm.tsx";

/** IGDB key (a free Twitch app) and the lookups switch. */
export function GameDatabaseSettings() {
  const qc = useQueryClient();
  const status = useQuery(lookupsQuery());
  const [editing, setEditing] = useState(false);
  const done = (s: LookupStatus) => {
    qc.setQueryData(keys.lookups, s);
    void qc.invalidateQueries({ queryKey: ["lookups", "search"] });
    void qc.invalidateQueries({ queryKey: keys.discover, exact: true });
  };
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
        {showForm && <IgdbKeyForm onSaved={() => setEditing(false)} onCancel={editing ? () => setEditing(false) : undefined} />}
      </div>
      {(toggle.isError || remove.isError) && <Banner tone="warn">{(toggle.error ?? remove.error)?.message}</Banner>}
    </section>
  );
}
