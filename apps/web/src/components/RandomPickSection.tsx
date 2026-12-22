import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { entryKey, type LibraryEntry } from "@zeta/shared";
import { Button, ChipGroup, landedReel, RandomPick, restingReel, SectionHeader, spinReel, useToast } from "@zeta/ui";
import { useState } from "react";
import { keys, libraryQuery } from "../lib/api.ts";
import { hiddenPicksQuery } from "../lib/discover.ts";
import { toSummary } from "../lib/games.ts";
import { lengthLabels, pickMeta, pickNote, pickPool, pickRandom, type RandomPickState, sourceLabels } from "../lib/randomPick.ts";
import { useAddToUpNext, useRemoveFromUpNext, useStartGame } from "../lib/upNext.ts";

/** Random pick on Discover. Works from the library already on this device: no lookups needed. */
export function RandomPickSection() {
  const library = useQuery(libraryQuery());
  const hidden = useQuery(hiddenPicksQuery());
  // Nothing to pick, whatever is hidden: don't hold space for it.
  if (library.data && !pickPool(library.data, { source: "all", length: "any" }).pool.length) return null;
  // Hold the space while loading, so the rows below don't jump.
  if (library.isPending || hidden.isPending) return <div aria-hidden className="h-[468px] roomy:h-[578px]" />;
  // Discover shows its own error; without the hidden list, spin everything.
  if (library.isError) return null;
  const hiddenKeys = new Set(hidden.data?.map((h) => h.key));
  return <Picker entries={library.data} spinnable={library.data.filter((e) => !hiddenKeys.has(entryKey(e.id)))} />;
}

function Picker({ entries, spinnable }: { entries: LibraryEntry[]; spinnable: LibraryEntry[] }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const start = useStartGame();
  const queue = useAddToUpNext();
  const unqueue = useRemoveFromUpNext();
  const [state, setState] = useState<RandomPickState>(
    () =>
      qc.getQueryData<RandomPickState>(keys.randomPick) ?? {
        source: "backlog",
        length: "any",
        seen: [],
        seenOnLanding: [],
        run: restingReel(pickPool(spinnable, { source: "backlog", length: "any" }).pool.map(toSummary)),
        entryId: null,
      },
  );
  const { source, sources, length, lengths, pool } = pickPool(spinnable, state);
  const spinning = state.run.start !== state.run.end;
  const picked = spinning ? undefined : entries.find((e) => e.id === state.entryId);
  if (!pool.length && !picked) return null;

  /** Reels at rest are kept, so opening the pick and coming back shows it again. */
  const rest = (next: RandomPickState) => {
    setState(next);
    qc.setQueryData(keys.randomPick, next);
  };
  const filter = (want: Partial<Pick<RandomPickState, "source" | "length">>) => {
    const next = pickPool(spinnable, { source, length, ...want });
    rest({ ...state, source: next.source, length: next.length, run: restingReel(next.pool.map(toSummary)), entryId: null });
  };
  const spin = () => {
    const next = pickRandom(pool, state.seen);
    if (!next) return;
    // Loads the wide art during the spin, so it is there when the reel lands.
    if (next.entry.game.heroUrl) new Image().src = next.entry.game.heroUrl;
    setState({ ...state, seenOnLanding: next.seen, entryId: next.entry.id, run: spinReel(pool.map(toSummary), toSummary(next.entry), state.run) });
  };
  const open = (id: number) => void navigate({ to: "/library/$entryId", params: { entryId: String(id) } });
  const onError = (err: Error) => toast({ text: err.message });

  const play = (e: LibraryEntry) =>
    start.mutate(e.id, {
      onSuccess: () => toast({ text: `Now playing ${e.game.title}`, action: { label: "Open", onClick: () => open(e.id) } }),
      onError,
    });
  const queueUp = (e: LibraryEntry) =>
    queue.mutate(
      { entryId: e.id },
      {
        onSuccess: () => toast({ text: `Added ${e.game.title} to Up next`, action: { label: "Undo", onClick: () => unqueue.mutate(e.id, { onError }) } }),
        onError,
      },
    );

  const onArt = "bg-on-art/15 text-on-art hover:bg-on-art/25";
  const canPlay = picked?.status === "backlog" || picked?.status === "paused";

  return (
    <section aria-label="Random pick" className="flex flex-col gap-3">
      <SectionHeader title="Random pick" />
      <RandomPick
        run={state.run}
        count={pool.length}
        result={picked ? { ...toSummary(picked), meta: pickMeta(picked), note: pickNote(picked) } : null}
        onSpin={spin}
        onLanded={() => rest({ ...state, seen: state.seenOnLanding, run: landedReel(state.run) })}
        onOpen={(g) => open(Number(g.id))}
        actions={
          picked &&
          (canPlay ? (
            <>
              <Button size="sm" variant="primary" icon="play" disabled={start.isPending} onClick={() => play(picked)}>Play it</Button>
              {picked.upNextPosition == null && (
                <Button size="sm" className={onArt} disabled={queue.isPending} onClick={() => queueUp(picked)}>Up next</Button>
              )}
            </>
          ) : (
            // Finished games open instead: starting one here would take it out of the finished total.
            <Button size="sm" variant="primary" onClick={() => open(picked.id)}>Open game</Button>
          ))
        }
        // A spin scrolls the card clear of the filter bar above (it only sticks on tall screens) and, on phones,
        // the nav and Add button below. A phone on its side only has room to clear the nav.
        className="scroll-mt-2 scroll-mb-[150px] tall:scroll-mt-[168px] squat:scroll-mt-0 squat:scroll-mb-[62px] md:scroll-mb-4"
      />
      {sources.length > 1 && (
        <ChipGroup
          aria-label="Pick from"
          options={sources.map((s) => ({ ...s, label: sourceLabels[s.value] }))}
          value={source}
          onChange={(v) => filter({ source: v })}
        />
      )}
      {lengths.length > 0 && (
        <ChipGroup
          aria-label="Time to beat"
          options={lengths.map((l) => ({ ...l, label: lengthLabels[l.value] }))}
          value={length}
          onChange={(v) => filter({ length: v })}
        />
      )}
    </section>
  );
}
