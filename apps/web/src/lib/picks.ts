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

/** The game a sheet is about. It outlives `open`, so the sheet keeps its contents until it is gone. */
export function usePickSheet() {
  const [state, setState] = useState<{ pick: DiscoverPick | null; open: boolean }>({ pick: null, open: false });
  return {
    ...state,
    show: (pick: DiscoverPick) => setState({ pick, open: true }),
    onOpenChange: (open: boolean) => setState((s) => ({ ...s, open })),
    /** Closes the sheet if it is still about this pick: it may have moved on to another. */
    closeFor: (key: string) => setState((s) => (s.pick?.key === key ? { ...s, open: false } : s)),
  };
}
