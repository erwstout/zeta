import { useQuery } from "@tanstack/react-query";
import { type DiscoverPick, igdbKey, type LibraryEntry, type RelatedGame } from "@zeta/shared";
import { PickRow, type PickSummary } from "@zeta/ui";
import { libraryQuery, lookupsQuery, relatedQuery } from "../lib/api.ts";
import { useAddPicks } from "../lib/discover.ts";
import { igdbIdOf } from "../lib/games.ts";
import { useOpenGame } from "../lib/nav.ts";
import { pickSummary, usePickSheet } from "../lib/picks.ts";
import { PickSheet } from "./PickSheet.tsx";

const relationLabel = { series: "Same series", similar: "Similar game" } as const;

/** Games in the same series, and similar ones. Only for IGDB games, while game lookups are on. */
export function RelatedGames({ entry }: { entry: LibraryEntry }) {
  const igdbId = igdbIdOf(entry);
  const lookups = useQuery(lookupsQuery());
  const available = !!igdbId && !!lookups.data?.available;
  const related = useQuery({ ...relatedQuery(igdbId ?? 0), enabled: available });
  const library = useQuery({ ...libraryQuery(), enabled: available });

  // Only when there is nothing to show: a failed reload keeps the row it had.
  if (!available || related.isLoadingError || library.isLoadingError) return null;
  // Hold the row's space while loading, so Manage below doesn't jump.
  if (related.isPending || library.isPending) return <div aria-hidden className="h-[337px]" />;
  if (!related.data.length) return null;
  return <Row games={related.data} library={library.data} />;
}

function Row({ games, library }: { games: RelatedGame[]; library: LibraryEntry[] }) {
  const openGame = useOpenGame();
  const viewing = usePickSheet();
  const { add, busy } = useAddPicks(viewing.closeFor);

  const owned = new Map(library.map((e) => [igdbIdOf(e), e.id] as const));
  const picks = games.map((g) => toPick(g, owned.get(g.igdbId) ?? null));
  const byKey = new Map<string, DiscoverPick>(picks.map((p) => [p.key, p]));
  const act = (otherwise: (p: DiscoverPick) => void) => (s: PickSummary) => {
    const p = byKey.get(s.id);
    if (!p) return;
    if (p.entryId != null) openGame(p.entryId);
    else otherwise(p);
  };

  return (
    <>
      <PickRow
        title="Related games"
        picks={picks.map(toSummary)}
        busyIds={busy}
        actionLabel="Add"
        onAction={act((p) => void add(p))}
        onOpen={act(viewing.show)}
      />
      <PickSheet
        pick={viewing.pick}
        open={viewing.open}
        onOpenChange={viewing.onOpenChange}
        adding={viewing.pick ? busy.has(viewing.pick.key) : false}
        onAdd={(p) => void add(p)}
      />
    </>
  );
}

/** Games I own open instead of being added. */
function toSummary(p: DiscoverPick): PickSummary {
  const card = { ...pickSummary(p), why: [p.why, p.releaseYear].filter(Boolean).join(" · ") };
  return p.entryId == null ? card : { ...card, actionLabel: "In library", actionIcon: "check", actionVariant: "ghost" };
}

/** Same key as the game's Discover pick, so adding it here takes it off Discover too. */
const toPick = (g: RelatedGame, entryId: number | null): DiscoverPick => ({
  key: igdbKey(g.igdbId),
  igdbId: g.igdbId,
  entryId,
  title: g.title,
  releaseYear: g.releaseYear,
  coverUrl: g.coverUrl,
  heroUrl: null,
  genres: g.genres,
  summary: g.summary,
  why: relationLabel[g.relation],
  comingSoon: g.comingSoon,
});
