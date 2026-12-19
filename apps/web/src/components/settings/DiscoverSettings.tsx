import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { HiddenPick } from "@zeta/shared";
import { Banner, Button, SectionHeader, SettingRow, Switch } from "@zeta/ui";
import { hiddenPicksQuery, useUnhidePick } from "../../lib/discover.ts";
import { keys } from "../../lib/api.ts";
import { useSettings } from "./useSettings.ts";

const reasonLabel = (h: HiddenPick) =>
  h.reason === "genre" ? `Not into ${h.genre}` : h.reason === "played" ? "Already played" : h.reason === "notInterested" ? "Not interested" : "Hidden";

/** Discover: show unreleased games, and restore hidden picks. */
export function DiscoverSettings() {
  const { settings, save } = useSettings();
  const hidden = useQuery(hiddenPicksQuery());
  const unhide = useUnhidePick();
  const qc = useQueryClient();
  const on = settings.data?.discoverUnreleased ?? true;
  return (
    <section className="flex flex-col gap-3">
      <SectionHeader title="Discover" />
      <p className="text-small text-muted">
        Picks are chosen and scored on your server. IGDB only sees the games in your library, the similar games and series
        of every game you played, and lists that are the same for everyone. Your ratings, favorites and taste never leave.
      </p>
      <div className="flex flex-col divide-y divide-line rounded-xl bg-surface px-4">
        <SettingRow
          title="Show unreleased games in Discover"
          hint="Coming-soon games in series you play."
          trailing={
            <Switch
              aria-label="Show unreleased games in Discover"
              checked={on}
              disabled={!settings.data || save.isPending}
              onCheckedChange={(discoverUnreleased) =>
                save.mutate({ discoverUnreleased }, { onSuccess: () => void qc.invalidateQueries({ queryKey: keys.discover }) })
              }
            />
          }
        />
        <div className="flex flex-col gap-2 py-4">
          <div className="font-semibold">Hidden picks</div>
          {hidden.isPending ? (
            <p className="text-small text-muted">Loading…</p>
          ) : hidden.isError ? (
            <Banner tone="warn">{hidden.error.message}</Banner>
          ) : hidden.data.length === 0 ? (
            <p className="text-small text-muted">Nothing hidden.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {hidden.data.map((h) => (
                <li key={h.key} className="flex items-center gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{h.title}</div>
                    <div className="text-small text-muted">{reasonLabel(h)}</div>
                  </div>
                  <Button
                    size="sm"
                    disabled={unhide.isPending && unhide.variables === h.key}
                    onClick={() => unhide.mutate(h.key, { onSuccess: () => void qc.invalidateQueries({ queryKey: keys.discoverHidden }) })}
                  >
                    Restore
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {(save.isError || unhide.isError) && <Banner tone="warn">{(save.error ?? unhide.error)?.message}</Banner>}
    </section>
  );
}
