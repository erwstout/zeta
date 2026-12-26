import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type HiddenPick, parsePickKey } from "@zeta/shared";
import { Banner, Button, SettingRow, Switch } from "@zeta/ui";
import { hiddenPicksQuery, useUnhidePick } from "../../lib/discover.ts";
import { keys } from "../../lib/api.ts";
import { plural } from "../../lib/format.ts";
import { useLookupsAvailable, useLookupsOff } from "../../lib/lookups.ts";
import { Loading, PartFailed } from "../QueryView.tsx";
import { useSettings } from "./useSettings.ts";
import { Rows, Section } from "../Section.tsx";

const reasonLabel = (h: HiddenPick) =>
  h.reason === "genre" ? `Not into ${h.genre}` : h.reason === "played" ? "Already played" : h.reason === "notInterested" ? "Not interested" : "Hidden";

/** Discover: show unreleased games, hide other versions of my games, and restore hidden picks. */
export function DiscoverSettings() {
  const { settings, save } = useSettings();
  const hidden = useQuery(hiddenPicksQuery());
  const unhide = useUnhidePick();
  const qc = useQueryClient();
  const lookups = useLookupsAvailable();
  const lookupsOff = useLookupsOff();
  // Picks of games I don't have come from IGDB: not shown while lookups are off.
  const shown = hidden.data?.filter((h) => lookups || parsePickKey(h.key).kind === "entry") ?? [];
  const leftOut = (hidden.data?.length ?? 0) - shown.length;
  return (
    <Section title="Discover">
      <p className="text-small text-muted">
        Picks are chosen and scored on your server. IGDB only sees the games in your library, their other versions if you hide those, the similar games and
        series of every game you played, and lists that are the same for everyone. It also sees which new games you open. Your ratings, favorites and taste
        never leave.
      </p>
      <Rows>
        <SettingRow
          title="Show unreleased games in Discover"
          hint="Coming-soon games in series you play."
          trailing={({ labelId, hintId }) => (
            <Switch
              aria-labelledby={labelId}
              aria-describedby={hintId}
              checked={settings.data?.discoverUnreleased ?? true}
              disabled={!settings.data || save.isPending}
              onCheckedChange={(discoverUnreleased) =>
                save.mutate({ discoverUnreleased }, { onSuccess: () => void qc.invalidateQueries({ queryKey: keys.discover }) })
              }
            />
          )}
        />
        <SettingRow
          title="Hide other versions of my games"
          hint="Originals, remasters, ports and expanded versions of games in your library, in Discover and Related games. Newer remakes still show."
          trailing={({ labelId, hintId }) => (
            <Switch
              aria-labelledby={labelId}
              aria-describedby={hintId}
              checked={settings.data?.hideVersions ?? false}
              disabled={!settings.data || save.isPending}
              onCheckedChange={(hideVersions) =>
                save.mutate(
                  { hideVersions },
                  {
                    onSuccess: () => {
                      void qc.invalidateQueries({ queryKey: keys.discover });
                      void qc.invalidateQueries({ queryKey: keys.relatedAll });
                    },
                  },
                )
              }
            />
          )}
        />
        <div className="flex flex-col gap-2 py-4">
          <div className="font-semibold">Hidden picks</div>
          {hidden.isLoadingError ? (
            <PartFailed title="Couldn't load hidden picks" query={hidden} />
          ) : hidden.isPending ? (
            <Loading />
          ) : shown.length === 0 ? (
            !leftOut && <p className="text-small text-muted">Nothing hidden.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {shown.map((h) => (
                <li key={h.key} className="flex items-center gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{h.title}</div>
                    <div className="text-small text-muted">{reasonLabel(h)}</div>
                  </div>
                  <Button size="sm" disabled={unhide.isPending && unhide.variables === h.key} onClick={() => unhide.mutate(h.key)}>
                    Restore
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {lookupsOff && leftOut > 0 && <p className="text-small text-muted">{plural(leftOut, "hidden new game")} will show here when game lookups are on.</p>}
        </div>
      </Rows>
      <PartFailed title="Couldn't load the Discover settings" query={settings} />
      {(save.isError || unhide.isError) && <Banner tone="warn">{(save.error ?? unhide.error)?.message}</Banner>}
    </Section>
  );
}
