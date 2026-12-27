import { useMutation, useQuery } from "@tanstack/react-query";
import type { LookupStatus } from "@zeta/shared";
import { Button, SettingRow } from "@zeta/ui";
import { useState } from "react";
import { api, lookupsQuery, read } from "../lib/api.ts";
import { useLookupsUpdated } from "../lib/lookups.ts";
import { ErrorBanner } from "./ErrorBanner.tsx";
import { IgdbKeyForm } from "./IgdbKeyForm.tsx";
import { useLateError } from "../lib/useLateError.ts";
import { useReturnFocus } from "../lib/useReturnFocus.ts";
import { useSaveError } from "../lib/useSaveError.ts";
import { PartFailed } from "./QueryView.tsx";
import { Rows, Section } from "./Section.tsx";
import { SwitchRow } from "./SwitchRow.tsx";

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
  const onError = useLateError("Couldn't change game lookups");
  const remove = useMutation({ mutationFn: () => read(api.lookups.igdb.$delete()), onSuccess: done, onError });
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => read(api.lookups.enabled.$put({ json: { enabled } })),
    onSuccess: (status) => {
      setEditing(false);
      return done(status);
    },
    onError,
  });
  const error = useSaveError(remove, toggle);

  const s = status.data;
  // Saving a key checks it with Twitch, so not while lookups are off.
  const showForm = s?.enabled && (editing || !s.configured);

  return (
    <Section title="Game database">
      <Rows>
        <SwitchRow
          title="Game lookups"
          hint="Search IGDB for games, art, ratings and time to beat. ZETA also checks IGDB in the background for details of the games in your library, like release dates, ratings and time to beat. Off = fully offline: add games by hand."
          checked={s?.enabled ?? true}
          disabled={!s || toggle.isPending}
          onChange={(on) => toggle.mutate(on)}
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
      <ErrorBanner error={error} />
    </Section>
  );
}
