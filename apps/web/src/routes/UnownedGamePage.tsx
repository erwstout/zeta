import { useQuery } from "@tanstack/react-query";
import { Navigate, useNavigate, useRouter } from "@tanstack/react-router";
import { type DiscoverPick, type GameDetails, igdbKey } from "@zeta/shared";
import { Button, GameHero, HeroSheet, IconButton } from "@zeta/ui";
import { type ReactNode, useState } from "react";
import { Addons } from "../components/Addons.tsx";
import { EmptyState } from "../components/EmptyState.tsx";
import { About } from "../components/game/About.tsx";
import { HidePickSheet } from "../components/HidePickSheet.tsx";
import { LoadFailed, Loading, PartFailed } from "../components/QueryView.tsx";
import { Ratings } from "../components/Ratings.tsx";
import { RelatedGames } from "../components/RelatedGames.tsx";
import { Screenshots } from "../components/Screenshots.tsx";
import { IgdbTimeToBeat } from "../components/TimeToBeat.tsx";
import { gameQuery, isNotFound, libraryQuery, lookupsQuery } from "../lib/api.ts";
import { useAddPicks, useHidePicks } from "../lib/discover.ts";
import { igdbArtSeed, igdbIdOf } from "../lib/games.ts";
import { useGoBack } from "../lib/nav.ts";
import { addPickAction } from "../lib/picks.ts";
import { usePageTitle } from "../lib/usePageTitle.ts";
import { heroOnPage, heroSheetOnPage } from "./GamePage.tsx";

/**
 * A game that isn't in my library: the game page with what IGDB knows, and Add instead of my details.
 * Once it is in the library (added here, or already), its library page takes this one's place.
 * All of it comes from IGDB, so with game lookups off there is nothing to show, not even what was loaded before.
 */
export function UnownedGamePage({ igdbId }: { igdbId: number }) {
  const navigate = useNavigate();
  const router = useRouter();
  // The card I came from. Read once: the page is still up while the next one opens.
  const [{ pick, suggested = false }] = useState(() => router.state.location.state);
  const library = useQuery(libraryQuery());
  const lookups = useQuery(lookupsQuery());
  const available = !!lookups.data?.available;
  const query = useQuery({ ...gameQuery(igdbId), enabled: available });
  const details = available ? query.data : undefined;
  const card = available ? pick : undefined;
  const gone = available && isNotFound(query.error);
  const off = lookups.data?.available === false;
  usePageTitle(off ? "Game lookups are off" : gone ? "Game not found" : (details?.title ?? card?.title));

  const owned = library.data?.find((e) => igdbIdOf(e) === igdbId);
  if (owned) return <Navigate to="/library/$entryId" params={{ entryId: String(owned.id) }} replace />;
  // Without the library, it can't say whether the game is mine.
  if (library.isLoadingError) return <LoadFailed title="Couldn't load your library" error={library.error} onRetry={() => void library.refetch()} />;
  if (lookups.isLoadingError) return <LoadFailed title="Couldn't load this game" error={lookups.error} onRetry={() => void lookups.refetch()} />;
  // Not before the library is here: it may be one of my games.
  if (lookups.isPending || library.isPending) return <Loading />;
  if (off) {
    return (
      <EmptyState icon="discover" title="Game lookups are off">
        <p>Games that aren't in your library come from IGDB. Turn on game lookups to see them.</p>
        <Button size="sm" className="mt-4" onClick={() => void navigate({ to: "/settings" })}>
          Settings
        </Button>
      </EmptyState>
    );
  }
  if (gone) {
    return (
      <EmptyState icon="discover" title="Game not found">
        IGDB doesn't have this game.
      </EmptyState>
    );
  }
  const game = details ? toPick(details, card) : card;
  if (!game)
    return query.isLoadingError ? <LoadFailed title="Couldn't load this game" error={query.error} onRetry={() => void query.refetch()} /> : <Loading />;
  return (
    <Game pick={game} suggested={suggested} igdbId={igdbId}>
      {details ? (
        <>
          <Ratings ratings={details.ratings} />
          <IgdbTimeToBeat times={details.timeToBeat} />
          <Screenshots igdbId={igdbId} title={details.title} />
          <About game={details} platforms={details.platforms} fromIgdb />
          <RelatedGames igdbId={igdbId} />
          <Addons igdbId={igdbId} />
        </>
      ) : (
        <>
          <PartFailed title="Couldn't load this game's details" query={query} />
          {!query.isLoadingError && <Loading />}
        </>
      )}
    </Game>
  );
}

interface GameProps {
  /** The game as a card has it: enough for the hero and for adding it. */
  pick: DiscoverPick;
  suggested: boolean;
  igdbId: number;
  children: ReactNode;
}

function Game({ pick, suggested, igdbId, children }: GameProps) {
  const { history } = useRouter();
  const back = useGoBack("/discover");
  const { add, busy } = useAddPicks();
  const hide = useHidePicks(add);
  const [hiding, setHiding] = useState(false);
  const action = addPickAction(pick);
  const adding = busy.has(pick.key);

  return (
    <div className="flex flex-col">
      <GameHero
        game={{ id: pick.key, title: pick.title, coverUrl: pick.coverUrl, heroUrl: pick.heroUrl, artSeed: igdbArtSeed(igdbId), genres: pick.genres }}
        label={pick.comingSoon ? "Not out yet" : "Not in your library"}
        onBack={back}
        actions={suggested && <IconButton variant="overlay" icon="hide" label="Hide" onClick={() => setHiding(true)} />}
        overlap
        collapse
        className={heroOnPage}
      />
      <HeroSheet className={heroSheetOnPage}>
        <section className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" icon={action.icon} disabled={adding} onClick={() => void add(pick)}>
              {action.label}
            </Button>
            {action.status !== "wishlist" && (
              <Button icon="star" disabled={adding} onClick={() => void add(pick, "wishlist")}>
                Wishlist
              </Button>
            )}
          </div>
          {suggested && <p className="font-semibold text-accent">{pick.why}</p>}
        </section>
        {children}
      </HeroSheet>
      <HidePickSheet
        pick={pick}
        open={hiding}
        onOpenChange={setHiding}
        onHide={async (choice) => {
          const here = history.location.state.__TSR_key;
          // I may have left while it was saving.
          if ((await hide(pick, choice)) && history.location.state.__TSR_key === here) back();
        }}
      />
    </div>
  );
}

/** IGDB's details as a pick. The card knows why it was picked, and may have art where the details have none. */
const toPick = (d: GameDetails, card: DiscoverPick | undefined): DiscoverPick => ({
  key: igdbKey(d.igdbId),
  igdbId: d.igdbId,
  entryId: null,
  title: d.title,
  releaseYear: d.releaseYear,
  coverUrl: card?.coverUrl ?? d.coverUrl,
  // The card's first: swapping one picture for another while I look at it is a jolt.
  heroUrl: card?.heroUrl ?? d.heroUrl,
  genres: d.genres,
  summary: d.summary,
  why: card?.why ?? "",
  comingSoon: d.comingSoon,
});
