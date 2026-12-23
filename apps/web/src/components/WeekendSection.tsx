import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, ChipGroup, PickRow, useToast } from "@zeta/ui";
import { useState } from "react";
import { useAppActions } from "../lib/actions.tsx";
import { keys, libraryQuery } from "../lib/api.ts";
import { hiddenPicksQuery } from "../lib/discover.ts";
import { plural } from "../lib/format.ts";
import { useOpenGame } from "../lib/nav.ts";
import { useStartGame } from "../lib/upNext.ts";
import { DEFAULT_WEEKEND_HOURS, finishable, fitsWeekend, type WeekendGame, type WeekendHours, weekendHours, weekendPick } from "../lib/weekend.ts";

/** Cards shown before "Show all". */
const FIRST = 12;

/** "What can I finish this weekend?" on Discover. Works from the library already on this device. */
export function WeekendSection() {
  const library = useQuery(libraryQuery());
  const hidden = useQuery(hiddenPicksQuery());
  // Hold the space while loading, so the rows below don't jump.
  if (library.isPending || hidden.isPending) return <div aria-hidden className="h-[420px]" />;
  const games = finishable(library.data ?? [], new Set(hidden.data?.map((h) => h.key)));
  // No game with time left to beat: more hours wouldn't help.
  return games.length ? <Weekend games={games} /> : null;
}

function Weekend({ games }: { games: WeekendGame[] }) {
  const qc = useQueryClient();
  const open = useOpenGame();
  const actions = useAppActions();
  const toast = useToast();
  const start = useStartGame();
  const [hours, setHours] = useState(() => qc.getQueryData<WeekendHours>(keys.weekendHours) ?? DEFAULT_WEEKEND_HOURS);
  const [all, setAll] = useState(false);
  const fits = fitsWeekend(games, hours);
  const shown = all ? fits : fits.slice(0, FIRST);

  return (
    <div className="flex flex-col gap-3">
      <PickRow
        title="Finish this weekend"
        hint={`${plural(fits.length, "game")} you could finish in ${hours}h. Ones you've started come first.`}
        controls={
          <ChipGroup
            aria-label="Free time"
            options={weekendHours.map((value) => ({ value, label: `${value}h` }))}
            value={hours}
            onChange={(h) => {
              setHours(h);
              setAll(false);
              // Kept while the app is open, like Random pick.
              qc.setQueryData(keys.weekendHours, h);
            }}
          />
        }
        empty={`Nothing fits in ${hours}h. ${hours === weekendHours.at(-1) ? "Your games all need more than that." : "Try more time."}`}
        picks={shown.map(weekendPick)}
        busyIds={start.isPending ? new Set([String(start.variables)]) : undefined}
        actionLabel="Play"
        actionIcon="play"
        onAction={(p) => {
          const entryId = Number(p.id);
          if (fits.find((g) => g.entry.id === entryId)?.entry.status === "playing") actions.logSession({ entryId });
          else {
            start.mutate(entryId, {
              onSuccess: () => toast({ text: `Now playing ${p.title}`, action: { label: "Open", onClick: () => open(entryId) } }),
              onError: (err) => toast({ text: err.message }),
            });
          }
        }}
        onOpen={(p) => open(p.id)}
      />
      {shown.length < fits.length && (
        <Button size="sm" className="self-start" onClick={() => setAll(true)}>Show all {fits.length}</Button>
      )}
    </div>
  );
}
