import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type DiscoverPick, igdbKey, type LibraryEntry, type RelatedGame } from "@zeta/shared";
import { PickRow, type PickSummary } from "@zeta/ui";
import { useState } from "react";
import { libraryQuery, lookupsQuery, relatedQuery } from "../lib/api.ts";
import { useAddPicks } from "../lib/discover.ts";
import { igdbArtSeed } from "../lib/games.ts";
import { PickSheet } from "./PickSheet.tsx";

const relationLabel = { series: "Same series", similar: "Similar game" } as const;

/** Games in the same series, and similar ones. Only for IGDB games, while game lookups are on. */
export function RelatedGames({ entry }: { entry: LibraryEntry }) {
  const igdbId = entry.game.source === "igdb" ? Number(entry.game.sourceId) : null;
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
  const navigate = useNavigate();
  const [viewing, setViewing] = useState<{ pick: DiscoverPick | null; open: boolean }>({ pick: null, open: false });
  // Leave the sheet alone if it has moved on to another game.
  const { add, busy } = useAddPicks((key) => setViewing((v) => (v.pick?.key === key ? { ...v, open: false } : v)));

  const owned = new Map(library.flatMap((e) => (e.game.source === "igdb" ? [[Number(e.game.sourceId), e.id] as const] : [])));
  const picks = games.map((g) => toPick(g, owned.get(g.igdbId) ?? null));
  const byKey = new Map<string, DiscoverPick>(picks.map((p) => [p.key, p]));
  const openEntry = (id: number) => void navigate({ to: "/library/$entryId", params: { entryId: String(id) } });
  const act = (otherwise: (p: DiscoverPick) => void) => (s: PickSummary) => {
    const p = byKey.get(s.id);
    if (p) p.entryId != null ? openEntry(p.entryId) : otherwise(p);
  };

  return (
    <>
      <PickRow
        title="Related games"
        picks={picks.map(toSummary)}
        busyIds={busy}
        actionLabel="Add"
        onAction={act((p) => void add(p))}
        onOpen={act((pick) => setViewing({ pick, open: true }))}
      />
      <PickSheet
        pick={viewing.pick}
        open={viewing.open}
        onOpenChange={(open) => setViewing((v) => ({ ...v, open }))}
        adding={viewing.pick ? busy.has(viewing.pick.key) : false}
        onAdd={(p) => void add(p)}
      />
    </>
  );
}

function toSummary(p: DiscoverPick): PickSummary {
  return {
    id: p.key,
    title: p.title,
    coverUrl: p.coverUrl,
    artSeed: igdbArtSeed(p.igdbId),
    why: [p.why, p.releaseYear].filter(Boolean).join(" · "),
    releaseYear: p.releaseYear,
    comingSoon: p.comingSoon,
    ...(p.entryId != null
      ? { actionLabel: "In library", actionIcon: "check" as const, actionVariant: "ghost" as const }
      : p.comingSoon
        ? { actionLabel: "Wishlist", actionIcon: "star" as const }
        : {}),
  };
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
