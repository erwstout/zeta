import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { DiscoverPick, LibraryEntry, RelatedGame } from "@zeta/shared";
import { PickRow, type PickSummary, useToast } from "@zeta/ui";
import { useState } from "react";
import { ApiError, lookupsQuery, relatedQuery } from "../lib/api.ts";
import { useAddPick } from "../lib/discover.ts";
import { igdbArtSeed } from "../lib/games.ts";
import { PickSheet } from "./PickSheet.tsx";

const relationLabel = { series: "Same series", similar: "Similar game" } as const;

const whyOf = (g: RelatedGame) => [relationLabel[g.relation], g.releaseYear].filter(Boolean).join(" · ");

/** Games in the same series, and similar ones. Only for IGDB games, while game lookups are on. */
export function RelatedGames({ entry }: { entry: LibraryEntry }) {
  const igdbId = entry.game.source === "igdb" ? Number(entry.game.sourceId) : null;
  const lookups = useQuery(lookupsQuery());
  const available = !!igdbId && !!lookups.data?.available;
  const related = useQuery({ ...relatedQuery(igdbId ?? 0), enabled: available });
  const navigate = useNavigate();
  const toast = useToast();
  const addPick = useAddPick();
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [viewing, setViewing] = useState<{ pick: DiscoverPick | null; open: boolean }>({ pick: null, open: false });

  if (!available || !related.data?.length) return null;
  const byKey = new Map(related.data.map((g) => [keyOf(g), g]));
  const openEntry = (id: number) => void navigate({ to: "/library/$entryId", params: { entryId: String(id) } });

  const add = (pick: DiscoverPick, force = false) => {
    if (pick.igdbId == null) return;
    const { key } = pick;
    // Games not out yet can't be played: they go on the wishlist.
    const status = pick.comingSoon ? "wishlist" : "backlog";
    setBusy((b) => new Set(b).add(key));
    addPick.mutate(
      { igdbId: pick.igdbId, key, status, force },
      {
        onSuccess: (added) => {
          setViewing((v) => ({ ...v, open: false }));
          toast({ text: `Added ${added.game.title} to your ${status}`, action: { label: "Open", onClick: () => openEntry(added.id) } });
        },
        onError: (err) => {
          // Remakes often share a title with a game I own: let me add them anyway.
          const sameTitle = err instanceof ApiError && err.status === 409 && err.body.duplicate && !err.body.exact;
          toast({ text: err.message, ...(sameTitle && { action: { label: "Add anyway", onClick: () => add(pick, true) } }) });
        },
        onSettled: () =>
          setBusy((b) => {
            const next = new Set(b);
            next.delete(key);
            return next;
          }),
      },
    );
  };

  const open = (g: RelatedGame) => (g.inLibrary != null ? openEntry(g.inLibrary) : setViewing({ pick: toPick(g), open: true }));
  const act = (fn: (g: RelatedGame) => void) => (p: PickSummary) => {
    const g = byKey.get(p.id);
    if (g) fn(g);
  };

  return (
    <>
      <PickRow
        title="Related games"
        picks={related.data.map(toSummary)}
        busyIds={busy}
        actionLabel="Add"
        onAction={act((g) => (g.inLibrary != null ? openEntry(g.inLibrary) : add(toPick(g))))}
        onOpen={act(open)}
      />
      <PickSheet
        pick={viewing.pick}
        open={viewing.open}
        onOpenChange={(o) => setViewing((v) => ({ ...v, open: o }))}
        adding={viewing.pick ? busy.has(viewing.pick.key) : false}
        onAdd={(p) => add(p)}
      />
    </>
  );
}

/** Same key as the game's Discover pick, so adding it here takes it off Discover too. */
const keyOf = (g: RelatedGame) => `igdb:${g.igdbId}`;

function toSummary(g: RelatedGame): PickSummary {
  return {
    id: keyOf(g),
    title: g.title,
    coverUrl: g.coverUrl,
    artSeed: igdbArtSeed(g.igdbId),
    why: whyOf(g),
    releaseYear: g.releaseYear,
    comingSoon: g.comingSoon,
    ...(g.inLibrary != null
      ? { actionLabel: "In library", actionIcon: "check" as const, actionVariant: "ghost" as const }
      : g.comingSoon
        ? { actionLabel: "Wishlist", actionIcon: "star" as const }
        : {}),
  };
}

const toPick = (g: RelatedGame): DiscoverPick => ({
  key: keyOf(g),
  igdbId: g.igdbId,
  entryId: g.inLibrary,
  title: g.title,
  releaseYear: g.releaseYear,
  coverUrl: g.coverUrl,
  heroUrl: null,
  genres: g.genres,
  summary: g.summary,
  why: relationLabel[g.relation],
  comingSoon: g.comingSoon,
});
