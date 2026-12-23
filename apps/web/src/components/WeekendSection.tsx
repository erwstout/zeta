import { useQuery, useQueryClient } from "@tanstack/react-query";
import { errorMessage } from "@zeta/shared";
import { Button, ChipGroup, PickRow, type PickSummary, useToast } from "@zeta/ui";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useAppActions } from "../lib/actions.tsx";
import { keys, libraryQuery } from "../lib/api.ts";
import { hiddenPicksQuery } from "../lib/discover.ts";
import { plural } from "../lib/format.ts";
import { useOpenGame } from "../lib/nav.ts";
import { useStartGame } from "../lib/upNext.ts";
import { DEFAULT_WEEKEND_HOURS, finishable, fitsWeekend, isStarted, type WeekendGame, type WeekendHours, weekendHours, weekendPick } from "../lib/weekend.ts";

/** Cards shown before "Show all". */
const FIRST = 12;

/** "What can I finish this weekend?" on Discover. Works from the library already on this device. */
export function WeekendSection() {
  const library = useQuery(libraryQuery());
  const hidden = useQuery(hiddenPicksQuery());
  // No game with time left to beat, whatever is hidden: don't hold space for it.
  if (library.data && !finishable(library.data, new Set()).length) return null;
  // Hold the space while loading, so the rows below don't jump.
  if (library.isPending || hidden.isPending) return <div aria-hidden className="h-[420px]" />;
  const games = finishable(library.data ?? [], new Set(hidden.data?.map((h) => h.key)));
  return games.length ? <Weekend games={games} /> : null;
}

/** The list as it was when these hours were picked. */
function newList(games: WeekendGame[], hours: WeekendHours) {
  const fits = fitsWeekend(games, hours);
  return { hours, order: fits.map((g) => g.entry.id), startedFirst: !!fits[0] && isStarted(fits[0]), all: false };
}

function Weekend({ games }: { games: WeekendGame[] }) {
  const qc = useQueryClient();
  const open = useOpenGame();
  const actions = useAppActions();
  const toast = useToast();
  const start = useStartGame();
  const root = useRef<HTMLDivElement>(null);
  const [list, setList] = useState(() => newList(games, qc.getQueryData<WeekendHours>(keys.weekendHours) ?? DEFAULT_WEEKEND_HOURS));
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const { hours, order, startedFirst, all } = list;

  // The order holds until the hours change: a game I start stays under my thumb, not swapped for
  // another with its own Play button. Games that fit since then go last.
  const place = new Map(order.map((id, i) => [id, i]));
  const at = (g: WeekendGame) => place.get(g.entry.id) ?? order.length;
  const fits = fitsWeekend(games, hours).sort((a, b) => at(a) - at(b));
  // Still true? The started ones may have been finished since.
  const saysStarted = startedFirst && !!fits[0] && isStarted(fits[0]);
  const shown = all ? fits : fits.slice(0, FIRST);

  // Not mutate() callbacks: those only run for the latest call, and several can run at once.
  const play = async (p: PickSummary) => {
    const entryId = Number(p.id);
    setBusy((b) => new Set(b).add(p.id));
    try {
      await start.mutateAsync(entryId);
      toast({ text: `Now playing ${p.title}`, action: { label: "Open", onClick: () => open(entryId) } });
    } catch (err) {
      toast({ text: `Couldn't start ${p.title}: ${errorMessage(err)}` });
    } finally {
      setBusy((b) => new Set([...b].filter((id) => id !== p.id)));
    }
  };

  const showAll = () => {
    // The button goes away: move focus to the first card it added.
    flushSync(() => setList({ ...list, all: true }));
    root.current?.querySelectorAll("li")[FIRST]?.querySelector("button")?.focus();
  };

  return (
    <div ref={root} className="flex flex-col gap-3">
      <PickRow
        title="Finish this weekend"
        hint={fits.length ? `${plural(fits.length, "game")} you could finish in ${hours}h.${saysStarted ? " Ones you've started come first." : ""}` : undefined}
        controls={
          <ChipGroup
            aria-label="Free time"
            options={weekendHours.map((value) => ({ value, label: `${value}h` }))}
            value={hours}
            onChange={(h) => {
              // Tapping the same hours again keeps the list as it is.
              if (h === hours) return;
              setList(newList(games, h));
              // Kept while the app is open, like Random pick.
              qc.setQueryData(keys.weekendHours, h);
            }}
          />
        }
        empty={`Nothing fits in ${hours}h. ${hours === weekendHours.at(-1) ? "Your games all need more than that." : "Try more time."}`}
        picks={shown.map(weekendPick)}
        listKey={hours}
        busyIds={busy}
        actionLabel="Play"
        actionIcon="play"
        onAction={(p) => {
          const entryId = Number(p.id);
          if (fits.find((g) => g.entry.id === entryId)?.entry.status === "playing") actions.logSession({ entryId });
          else void play(p);
        }}
        onOpen={(p) => open(p.id)}
      />
      {shown.length < fits.length && (
        <Button size="sm" className="self-start" onClick={showAll}>Show all {fits.length}</Button>
      )}
    </div>
  );
}
