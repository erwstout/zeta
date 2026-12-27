import type { DiscoverPick } from "@zeta/shared";
import type { PickSummary } from "@zeta/ui";
import { useState } from "react";
import { igdbArtSeed } from "./games.ts";

/** What adding a pick does, in words. Games not out yet can't be played: they go on the wishlist. */
export const addPickAction = (p: Pick<DiscoverPick, "comingSoon">) =>
  p.comingSoon
    ? ({ status: "wishlist", label: "Add to wishlist", icon: "star" } as const)
    : ({ status: "backlog", label: "Add to backlog", icon: "plus" } as const);

/** A pick as a card shows it. */
export function pickSummary(p: DiscoverPick): PickSummary {
  return {
    id: p.key,
    title: p.title,
    coverUrl: p.coverUrl,
    artSeed: igdbArtSeed(p.igdbId),
    why: p.why,
    releaseYear: p.releaseYear,
    comingSoon: p.comingSoon,
    ...(p.comingSoon && p.entryId == null ? { actionLabel: "Wishlist", actionIcon: "star" as const } : {}),
  };
}

/** Cards only know a pick's key: turns a handler for picks into one for their cards. */
export function onPick(picks: DiscoverPick[]) {
  const byKey = new Map<string, DiscoverPick>(picks.map((p) => [p.key, p]));
  return (handle: (pick: DiscoverPick) => void) => (card: PickSummary) => {
    const pick = byKey.get(card.id);
    if (pick) handle(pick);
  };
}

/** The pick a sheet is about. It outlives `open`, so the sheet keeps its contents until it is gone. */
export function usePickSheet() {
  const [state, setState] = useState<{ pick: DiscoverPick | null; open: boolean }>({ pick: null, open: false });
  return {
    ...state,
    show: (pick: DiscoverPick) => setState({ pick, open: true }),
    onOpenChange: (open: boolean) => setState((s) => ({ ...s, open })),
  };
}
