import { useQuery } from "@tanstack/react-query";
import { type HiddenPick, parsePickKey } from "@zeta/shared";
import { Button } from "@zeta/ui";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { hiddenPicksQuery, useUnhidePick } from "../../lib/discover.ts";
import { plural } from "../../lib/format.ts";
import { useLookupsAvailable, useLookupsOff } from "../../lib/lookups.ts";
import { useLateError } from "../../lib/useLateError.ts";
import { useSaveError } from "../../lib/useSaveError.ts";
import { ErrorBanner } from "../ErrorBanner.tsx";
import { Loading, PartFailed } from "../QueryView.tsx";
import { useSettings } from "./useSettings.ts";
import { Rows, Section } from "../Section.tsx";
import { SwitchRow } from "../SwitchRow.tsx";

/** Hidden picks shown before "Show all". */
const HIDDEN = 5;

const reasonLabel = (h: HiddenPick) =>
  h.reason === "genre" ? `Not into ${h.genre}` : h.reason === "played" ? "Already played" : h.reason === "notInterested" ? "Not interested" : "Hidden";

/** Discover: show unreleased games, hide other versions of my games, and restore hidden picks. */
export function DiscoverSettings() {
  const { settings, save } = useSettings();
  const hidden = useQuery(hiddenPicksQuery());
  const unhide = useUnhidePick(useLateError("Couldn't restore the pick"));
  const error = useSaveError(save, unhide);
  const lookups = useLookupsAvailable();
  const lookupsOff = useLookupsOff();
  // Picks of games I don't have come from IGDB: not shown while lookups are off.
  const shown = hidden.data?.filter((h) => lookups || parsePickKey(h.key).kind === "entry") ?? [];
  const leftOut = (hidden.data?.length ?? 0) - shown.length;
  const [open, setOpen] = useState(false);
  const heading = useRef<HTMLDivElement>(null);
  const toggle = () => {
    flushSync(() => setOpen(!open));
    // The button sits under a list that can be very long: closing it from there would leave you somewhere further down the page.
    if (open) heading.current?.scrollIntoView({ block: "center" });
  };
  return (
    <Section title="Discover">
      <p className="text-small text-muted">
        Picks are chosen and scored on your server. IGDB only sees the games in your library, their other versions if you hide those, the similar games and
        series of every game you played, and lists that are the same for everyone. It also sees which new games you open. Your ratings, favorites and taste
        never leave.
      </p>
      <Rows>
        <SwitchRow
          title="Show unreleased games in Discover"
          hint="Coming-soon games in series you play."
          checked={settings.data?.discoverUnreleased ?? true}
          disabled={!settings.data || save.isPending}
          onChange={(discoverUnreleased) => save.mutate({ discoverUnreleased })}
        />
        <SwitchRow
          title="Hide other versions of my games"
          hint="Originals, remasters, ports and expanded versions of games in your library, in Discover and Related games. Newer remakes still show."
          checked={settings.data?.hideVersions ?? false}
          disabled={!settings.data || save.isPending}
          onChange={(hideVersions) => save.mutate({ hideVersions })}
        />
        <div className="flex flex-col gap-2 py-4">
          <div ref={heading} className="font-semibold">
            Hidden picks
          </div>
          {hidden.isLoadingError ? (
            <PartFailed title="Couldn't load hidden picks" query={hidden} />
          ) : hidden.isPending ? (
            <Loading />
          ) : shown.length === 0 ? (
            !leftOut && <p className="text-small text-muted">Nothing hidden.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {shown.slice(0, open ? undefined : HIDDEN).map((h) => (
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
          {shown.length > HIDDEN && (
            <Button size="sm" className="self-start" aria-expanded={open} onClick={toggle}>
              {open ? "Show less" : `Show all ${shown.length}`}
            </Button>
          )}
          {lookupsOff && leftOut > 0 && <p className="text-small text-muted">{plural(leftOut, "hidden new game")} will show here when game lookups are on.</p>}
        </div>
      </Rows>
      <PartFailed title="Couldn't load the Discover settings" query={settings} />
      <ErrorBanner error={error} />
    </Section>
  );
}
