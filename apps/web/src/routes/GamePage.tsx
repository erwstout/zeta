import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCanGoBack, useNavigate, useRouter } from "@tanstack/react-router";
import type { GameStatus, LibraryEntry } from "@zeta/shared";
import { Banner, Button, CountUp, formatMinutes, GameHero, HeroSheet, IconButton, MetaGrid, StarRating, useToast } from "@zeta/ui";
import { Fragment, useState } from "react";
import { Addons } from "../components/Addons.tsx";
import { EarlierPlaytimeSheet } from "../components/EarlierPlaytimeSheet.tsx";
import { EditGameSheet } from "../components/EditGameSheet.tsx";
import { EmptyState } from "../components/EmptyState.tsx";
import { ArtButtons, RestoreArtButton } from "../components/game/ArtButtons.tsx";
import { DeleteSheet } from "../components/game/DeleteSheet.tsx";
import { Notes } from "../components/game/Notes.tsx";
import { PlayLog } from "../components/game/PlayLog.tsx";
import { UpNextButton } from "../components/game/UpNextButton.tsx";
import { QueryView } from "../components/QueryView.tsx";
import { Ratings } from "../components/Ratings.tsx";
import { RelatedGames } from "../components/RelatedGames.tsx";
import { Section } from "../components/Section.tsx";
import { ScreenshotButton, ScreenshotRow } from "../components/game/Screenshots.tsx";
import { useMock } from "../../mock/variant.ts";
import { StatusSheet } from "../components/StatusSheet.tsx";
import { TimeToBeat } from "../components/TimeToBeat.tsx";
import { useAppActions } from "../lib/actions.tsx";
import { entryQuery, isNotFound, keys, libraryQuery } from "../lib/api.ts";
import { formatDate } from "../lib/format.ts";
import { playedOnSteam, toSummary, usePatchEntry } from "../lib/games.ts";
import { useLookupsAvailable } from "../lib/lookups.ts";
import { usePageTitle } from "../lib/usePageTitle.ts";

/** One game: hero, status, my details, ratings, time to beat, notes, play log, about, related games. */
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
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const navigate = useNavigate();
  const toast = useToast();
  const patch = usePatchEntry(entry.id);
  // Its own mutation, so the stars can show the rating being saved: the next tap or key goes on from there.
  const rate = usePatchEntry(entry.id);
  const rating = (rate.isPending ? rate.variables.rating : entry.rating) ?? 0;
  const actions = useAppActions();
  const lookups = useLookupsAvailable();
  const [sheet, setSheet] = useState<"status" | "edit" | "delete" | "earlier" | null>(null);
  const game = toSummary(entry);
  const mock = useMock();
  // Not a mutate() callback: a star tapped before the answer would drop it.
  const setStatus = async (status: GameStatus) => {
    try {
      await patch.mutateAsync({ status });
    } catch {
      return; // Shown above the details.
    }
    if (status === "completed" && entry.status !== "completed") actions.celebrate(entry.id);
  };
  const back = () => (canGoBack ? router.history.back() : void navigate({ to: "/library" }));

  return (
    <div className="flex flex-col">
      <GameHero
        game={game}
        onBack={back}
        actions={
          <>
            {mock.design === "button" && <ScreenshotButton shots={mock.shots} title={entry.game.title} />}
            <IconButton variant="overlay" icon="edit" label="Edit details" onClick={() => setSheet("edit")} />
          </>
        }
        overlap
        collapse
        className="-mx-5 -mt-6 md:mx-0 md:mt-0 md:rounded-t-[calc(var(--radius-2xl)*(1-var(--hero-p,0)))]"
      />

      <HeroSheet className="-mx-5 *:animate-rise flex flex-col gap-8 px-5 md:mx-0 md:px-0">
        <section className="flex flex-wrap items-center gap-3">
          <Button variant="primary" icon="play" onClick={() => actions.logSession({ entryId: entry.id })}>
            Log session
          </Button>
          <Button onClick={() => setSheet("status")}>Change status</Button>
          <UpNextButton entry={entry} />
          <StarRating label="My rating" value={rating / 2} onChange={(v) => rate.mutate({ rating: v ? Math.round(v * 2) : null })} />
        </section>
        {(patch.isError || rate.isError) && (
          <Banner tone="warn" title="Couldn't save">
            {(patch.error ?? rate.error)?.message}
          </Banner>
        )}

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
        {mock.design === "row" && <ScreenshotRow shots={mock.shots} title={entry.game.title} />}
        <About entry={entry} />
        <RelatedGames entry={entry} />
        <Addons entry={entry} />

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

/** What the game is: summary, then who made it, when it came out and how it's played. */
function About({ entry }: { entry: LibraryEntry }) {
  const { game } = entry;
  const facts = [
    { label: game.studios.length > 1 ? "Studios" : "Studio", value: game.studios.join(", ") },
    // Only a year when the exact day isn't known.
    { label: "Release date", value: game.releasedOn ? formatDate(game.releasedOn) : game.releaseYear },
    { label: "Game modes", value: game.gameModes.join(", ") },
    { label: "Genres", value: game.genres.join(", ") },
  ].filter((f) => f.value);
  if (!game.summary && !facts.length) return null;
  return (
    <Section title="About">
      <div className="flex flex-col gap-4 rounded-xl bg-surface p-4">
        {game.summary && <p className="whitespace-pre-line">{game.summary}</p>}
        {facts.length > 0 && (
          <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-2">
            {facts.map((f) => (
              <Fragment key={f.label}>
                <dt className="text-label font-bold uppercase text-muted">{f.label}</dt>
                <dd className="min-w-0 break-words font-semibold">{f.value}</dd>
              </Fragment>
            ))}
          </dl>
        )}
        {game.source === "igdb" && <p className="text-small text-muted">Data from IGDB</p>}
      </div>
    </Section>
  );
}
