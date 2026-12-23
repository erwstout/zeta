import { useQuery } from "@tanstack/react-query";
import { useCanGoBack, useNavigate, useRouter } from "@tanstack/react-router";
import type { LibraryEntry } from "@zeta/shared";
import { Banner, Button, formatMinutes, GameHero, HeroSheet, IconButton, MetaGrid, StarRating, useToast } from "@zeta/ui";
import { useState } from "react";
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
import { RelatedGames } from "../components/RelatedGames.tsx";
import { Section } from "../components/Section.tsx";
import { StatusSheet } from "../components/StatusSheet.tsx";
import { TimeToBeat } from "../components/TimeToBeat.tsx";
import { useAppActions } from "../lib/actions.tsx";
import { entryQuery, isNotFound } from "../lib/api.ts";
import { formatDate } from "../lib/format.ts";
import { playedOnSteam, toSummary, usePatchEntry } from "../lib/games.ts";
import { usePageTitle } from "../lib/usePageTitle.ts";

/** One game: hero, status, my details, time to beat, notes, play log, about, related games. */
export function GamePage({ id }: { id: number }) {
  const entry = useQuery(entryQuery(id));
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
  const [sheet, setSheet] = useState<"status" | "edit" | "delete" | "earlier" | null>(null);
  const game = toSummary(entry);
  const back = () => (canGoBack ? router.history.back() : void navigate({ to: "/library" }));

  return (
    <div className="flex flex-col">
      <GameHero
        game={game}
        onBack={back}
        actions={<IconButton variant="overlay" icon="edit" label="Edit details" onClick={() => setSheet("edit")} />}
        overlap
        collapse
        className="-mx-5 -mt-6 md:mx-0 md:mt-0 md:rounded-t-[calc(var(--radius-2xl)*(1-var(--hero-p,0)))]"
      />

      <HeroSheet className="-mx-5 flex flex-col gap-8 px-5 md:mx-0 md:px-0">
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

        <TimeToBeat entry={entry} />
        <Notes entry={entry} />
        <PlayLog entry={entry} onEarlier={() => setSheet("earlier")} />
        <About entry={entry} />
        <RelatedGames entry={entry} />
        <Addons entry={entry} />

        <Section title="Manage">
          <ArtButtons entry={entry} kind="cover" />
          <ArtButtons entry={entry} kind="hero" />
          {entry.game.source === "igdb" && <RestoreArtButton entry={entry} />}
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
        onPick={(status) => patch.mutate({ status })}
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
  if (!entry.earlier && !steam) return formatMinutes(entry.minutesPlayed);
  const logged = entry.minutesLogged;
  return (
    <>
      {formatMinutes(entry.minutesPlayed)}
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

function About({ entry }: { entry: LibraryEntry }) {
  const { game } = entry;
  if (!game.summary && !game.releaseYear && !game.genres.length) return null;
  return (
    <Section title="About">
      <div className="flex flex-col gap-3 rounded-xl bg-surface p-4">
        {game.summary && <p className="whitespace-pre-line">{game.summary}</p>}
        <p className="text-small text-muted">
          {[game.releaseYear, game.genres.join(", ")].filter(Boolean).join(" · ")}
          {game.source === "igdb" && " · Data from IGDB"}
        </p>
      </div>
    </Section>
  );
}
