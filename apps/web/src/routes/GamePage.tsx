import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { GameStatus, LibraryEntry } from "@zeta/shared";
import { Button, CountUp, formatMinutes, GameHero, HeroSheet, IconButton, MetaGrid, StarRating, useToast } from "@zeta/ui";
import { useState } from "react";
import { Addons } from "../components/Addons.tsx";
import { EarlierPlaytimeSheet } from "../components/EarlierPlaytimeSheet.tsx";
import { EditGameSheet } from "../components/EditGameSheet.tsx";
import { EmptyState } from "../components/EmptyState.tsx";
import { ErrorBanner } from "../components/ErrorBanner.tsx";
import { About } from "../components/game/About.tsx";
import { ArtButtons, RestoreArtButton } from "../components/game/ArtButtons.tsx";
import { DeleteSheet } from "../components/game/DeleteSheet.tsx";
import { Notes } from "../components/game/Notes.tsx";
import { PlayLog } from "../components/game/PlayLog.tsx";
import { UpNextButton } from "../components/game/UpNextButton.tsx";
import { QueryView } from "../components/QueryView.tsx";
import { Ratings } from "../components/Ratings.tsx";
import { RelatedGames } from "../components/RelatedGames.tsx";
import { Section } from "../components/Section.tsx";
import { Screenshots } from "../components/Screenshots.tsx";
import { StatusSheet } from "../components/StatusSheet.tsx";
import { TimeToBeat } from "../components/TimeToBeat.tsx";
import { useAppActions } from "../lib/actions.tsx";
import { entryQuery, isNotFound, keys, libraryQuery } from "../lib/api.ts";
import { formatDate } from "../lib/format.ts";
import { igdbIdOf, playedOnSteam, toSummary, usePatchEntry } from "../lib/games.ts";
import { useLookupsAvailable } from "../lib/lookups.ts";
import { useGoBack } from "../lib/nav.ts";
import { usePageTitle } from "../lib/usePageTitle.ts";
import { useSaveError } from "../lib/useSaveError.ts";

/** Edge to edge on a phone. The top corners square off as the hero collapses. */
export const heroOnPage = "-mx-5 -mt-6 md:mx-0 md:mt-0 md:rounded-t-[calc(var(--radius-2xl)*(1-var(--hero-p,0)))]";
export const heroSheetOnPage = "-mx-5 *:animate-rise flex flex-col gap-8 px-5 md:mx-0 md:px-0";

/** One game: hero, status, my details, ratings, time to beat, notes, play log, screenshots, about, related games. */
export function GamePage({ id }: { id: number }) {
  const qc = useQueryClient();
  // The library list has the same entry: start from it, so the page is there at once (and its cover can fly in).
  const entry = useQuery({
    ...entryQuery(id),
    initialData: () => qc.getQueryData(libraryQuery().queryKey)?.find((e) => e.id === id),
    initialDataUpdatedAt: () => {
      const list = qc.getQueryState(keys.library);
      // The list is known to be out of date: load the entry right away.
      return list?.isInvalidated ? 0 : list?.dataUpdatedAt;
    },
  });
  // Gone for good (deleted here or on another device), even if an old copy is still cached.
  const gone = isNotFound(entry.error);
  usePageTitle(gone ? "Game not found" : (entry.data?.game.title ?? (entry.error ? "Couldn't load this game" : undefined)));

  if (gone) {
    return (
      <EmptyState icon="library" title="Game not found">
        It may have been deleted.
      </EmptyState>
    );
  }
  return (
    <QueryView query={entry} failed="Couldn't load this game">
      {(data) => <GameDetails entry={data} />}
    </QueryView>
  );
}

function GameDetails({ entry }: { entry: LibraryEntry }) {
  const back = useGoBack("/library");
  const navigate = useNavigate();
  const toast = useToast();
  const patch = usePatchEntry(entry.id);
  // Its own mutation, so the stars can show the rating being saved: the next tap or key goes on from there.
  const rate = usePatchEntry(entry.id);
  const error = useSaveError(patch, rate);
  const rating = (rate.isPending ? rate.variables.rating : entry.rating) ?? 0;
  const actions = useAppActions();
  const lookups = useLookupsAvailable();
  const [sheet, setSheet] = useState<"status" | "edit" | "delete" | "earlier" | null>(null);
  const game = toSummary(entry);
  // Not a mutate() callback: a star tapped before the answer would drop it.
  const setStatus = async (status: GameStatus) => {
    try {
      await patch.mutateAsync({ status });
    } catch {
      return; // Shown above the details.
    }
    if (status === "completed" && entry.status !== "completed") actions.celebrate(entry.id);
  };

  return (
    <div className="flex flex-col">
      <GameHero
        game={game}
        onBack={back}
        actions={<IconButton variant="overlay" icon="edit" label="Edit details" onClick={() => setSheet("edit")} />}
        overlap
        collapse
        className={heroOnPage}
      />

      <HeroSheet className={heroSheetOnPage}>
        <section className="flex flex-wrap items-center gap-3">
          <Button variant="primary" icon="play" onClick={() => actions.logSession({ entryId: entry.id })}>
            Log session
          </Button>
          <Button onClick={() => setSheet("status")}>Change status</Button>
          <UpNextButton entry={entry} />
          <StarRating label="My rating" value={rating / 2} onChange={(v) => rate.mutate({ rating: v ? Math.round(v * 2) : null })} />
        </section>
        <ErrorBanner title="Couldn't save" error={error} />

        <Section title="My details" action={{ label: "Edit", onClick: () => setSheet("edit") }}>
          <MetaGrid
            items={[
              { label: "Platform", value: entry.platforms.join(", ") || "—" },
              { label: "Store", value: entry.storefront ?? "—" },
              { label: "Played", value: <Played entry={entry} /> },
              // Left out when Played is this same number.
              ...(entry.steam && !(entry.steam.counted && entry.steam.minutes === entry.minutesPlayed)
                ? [{ label: "On Steam", value: entry.steam.minutes ? formatMinutes(entry.steam.minutes) : "Not played" }]
                : []),
              { label: "Added", value: formatDate(entry.createdAt) },
              { label: "Started", value: formatDate(entry.startedOn) },
              { label: "Finished", value: <Finished entry={entry} /> },
            ]}
          />
        </Section>

        <Ratings ratings={entry.game.ratings} />
        <TimeToBeat entry={entry} />
        <Notes entry={entry} />
        <PlayLog entry={entry} onEarlier={() => setSheet("earlier")} />
        <Screenshots igdbId={igdbIdOf(entry)} title={entry.game.title} />
        <About game={entry.game} fromIgdb={entry.game.source === "igdb"} />
        <RelatedGames igdbId={igdbIdOf(entry)} />
        <Addons igdbId={igdbIdOf(entry)} />

        <Section title="Manage">
          <ArtButtons entry={entry} kind="cover" />
          <ArtButtons entry={entry} kind="hero" />
          {lookups && entry.game.source === "igdb" && <RestoreArtButton entry={entry} />}
          <div>
            <Button icon="trash" onClick={() => setSheet("delete")}>
              Delete game
            </Button>
          </div>
        </Section>
      </HeroSheet>

      <StatusSheet
        open={sheet === "status"}
        onOpenChange={(o) => setSheet(o ? "status" : null)}
        value={entry.status}
        onPick={(status) => void setStatus(status)}
      />
      <EarlierPlaytimeSheet entry={entry} open={sheet === "earlier"} onOpenChange={(o) => setSheet(o ? "earlier" : null)} />
      <EditGameSheet entry={entry} open={sheet === "edit"} onOpenChange={(o) => setSheet(o ? "edit" : null)} />
      <DeleteSheet
        entry={entry}
        open={sheet === "delete"}
        onOpenChange={(o) => setSheet(o ? "delete" : null)}
        onDeleted={() => {
          toast({ text: `Deleted ${entry.game.title}` });
          void navigate({ to: "/library", replace: true });
        }}
      />
    </div>
  );
}

/** Total played, and where it comes from: Steam, or earlier playtime plus the log. */
function Played({ entry }: { entry: LibraryEntry }) {
  if (!entry.minutesPlayed) return "—";
  const steam = playedOnSteam(entry);
  const total = <CountUp value={entry.minutesPlayed} format={formatMinutes} />;
  if (!entry.earlier && !steam) return total;
  const logged = entry.minutesLogged;
  return (
    <>
      {total}
      <span className="block truncate text-small font-normal text-muted">
        {steam || !entry.earlier ? "From Steam" : `${formatMinutes(entry.earlier.minutes)} earlier${logged > 0 ? ` + ${formatMinutes(logged)} logged` : ""}`}
      </span>
    </>
  );
}

/** Finish date, and whether it's left out of the yearly finished stat. */
function Finished({ entry }: { entry: LibraryEntry }) {
  return (
    <>
      {formatDate(entry.finishedOn)}
      {entry.status === "completed" && entry.finishedOn && !entry.finishCounts && (
        <span className="block truncate text-small font-normal text-muted">Ignored in yearly stats</span>
      )}
    </>
  );
}
