import { useMutation, useQuery } from "@tanstack/react-query";
import type { LookupStatus } from "@zeta/shared";
import { Banner, Button, SettingRow, Switch } from "@zeta/ui";
import { useState } from "react";
import { api, lookupsQuery, read } from "../lib/api.ts";
import { useLookupsUpdated } from "../lib/lookups.ts";
import { IgdbKeyForm } from "./IgdbKeyForm.tsx";
import { useReturnFocus } from "../lib/useReturnFocus.ts";
import { PartFailed } from "./QueryView.tsx";
import { Rows, Section } from "./Section.tsx";

const keyHint = ({ configured, enabled }: LookupStatus) => {
  if (!enabled) return configured ? "Saved, but not used while game lookups are off." : "Not set. Turn on game lookups to add one.";
  return configured ? "Saved. Searches run on this server, never in your browser." : "Not set. Create a free Twitch app to get one.";
};

/** IGDB key (a free Twitch app) and the lookups switch. */
export function GameDatabaseSettings() {
  const status = useQuery(lookupsQuery());
  const [editing, setEditing] = useState(false);
  const change = useReturnFocus(editing);
  const done = useLookupsUpdated();
  const remove = useMutation({ mutationFn: () => read(api.lookups.igdb.$delete()), onSuccess: done });
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => read(api.lookups.enabled.$put({ json: { enabled } })),
    onSuccess: (status) => {
      setEditing(false);
      done(status);
    },
  });

  const s = status.data;
  // Saving a key checks it with Twitch, so not while lookups are off.
  const showForm = s?.enabled && (editing || !s.configured);

  return (
    <Section title="Game database">
      <Rows>
        <SettingRow
          title="Game lookups"
          hint="Search IGDB for games, art, ratings and time to beat. ZETA also checks IGDB in the background for details of the games in your library, like release dates, ratings and time to beat. Off = fully offline: add games by hand."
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
          hint={!s ? undefined : keyHint(s)}
          trailing={
            s?.configured && !showForm ? (
              <div className="flex gap-2">
                {s.enabled && (
                  <Button ref={change} size="sm" onClick={() => setEditing(true)}>
                    Change
                  </Button>
                )}
                <Button size="sm" disabled={remove.isPending} onClick={() => remove.mutate()}>
                  Remove
                </Button>
              </div>
            ) : undefined
          }
        />
        {showForm && <IgdbKeyForm onSaved={() => setEditing(false)} onCancel={editing ? () => setEditing(false) : undefined} />}
      </Rows>
      <PartFailed title="Couldn't load this section" query={status} />
      {(toggle.isError || remove.isError) && <Banner tone="warn">{(toggle.error ?? remove.error)?.message}</Banner>}
    </Section>
  );
}
