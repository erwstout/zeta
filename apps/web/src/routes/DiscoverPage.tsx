import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { DiscoverPick, DiscoverRow, DiscoverState, HidePick } from "@zeta/shared";
import { Banner, Button, PickRow, ScreenHeader, useToast } from "@zeta/ui";
import { useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState.tsx";
import { HidePickSheet } from "../components/HidePickSheet.tsx";
import { PickSheet } from "../components/PickSheet.tsx";
import { useAppActions } from "../lib/actions.tsx";
import { keys } from "../lib/api.ts";
import { discoverQuery, useAddPick, useHidePick, useRefreshDiscover, useUnhidePick } from "../lib/discover.ts";
import { useAddToUpNext, useRemoveFromUpNext } from "../lib/upNext.ts";

const rowHints: Partial<Record<DiscoverRow["id"], string>> = {
  backlog: "Games you already own: short ones, and ones that have waited longest.",
};

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function updatedLabel(iso: string, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (min < 1) return "Updated just now";
  if (min < 60) return `Updated ${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `Updated ${h} h ago`;
  const d = Math.round(h / 24);
  return `Updated ${d} day${d === 1 ? "" : "s"} ago`;
}

/** Discover: picks from my own library, worked out on my server. */
export function DiscoverPage() {
  const discover = useQuery(discoverQuery());
  const refresh = useRefreshDiscover();
  const toast = useToast();
  useEffect(() => {
    document.title = "Discover · ZETA";
  }, []);
  const state = discover.data;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <ScreenHeader
          title="Discover"
          actions={
            state?.lookups && state.rated >= state.ratedNeeded ? (
              <Button size="sm" icon="refresh" disabled={state.refreshing || refresh.isPending} onClick={() => refresh.mutate(undefined, { onError: (err) => toast({ text: err.message }) })}>
                {state.refreshing ? "Refreshing…" : "Refresh"}
              </Button>
            ) : undefined
          }
        />
        <p className="text-small text-muted">
          Picks from your own library, worked out on your server.
          {state?.refreshedAt && !state.refreshing && ` ${updatedLabel(state.refreshedAt)}.`}
        </p>
      </div>
      {discover.isPending ? (
        <p className="text-muted">Loading…</p>
      ) : discover.isError ? (
        <EmptyState icon="warn" title="Couldn't load Discover">{discover.error.message}</EmptyState>
      ) : (
        <Discover state={discover.data} />
      )}
    </div>
  );
}

function Discover({ state }: { state: DiscoverState }) {
  const navigate = useNavigate();
  const actions = useAppActions();
  const toast = useToast();
  const qc = useQueryClient();
  const addPick = useAddPick();
  const hide = useHidePick();
  const unhide = useUnhidePick();
  const queue = useAddToUpNext();
  const unqueue = useRemoveFromUpNext();
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [hiding, setHiding] = useState<{ pick: DiscoverPick | null; open: boolean }>({ pick: null, open: false });
  const [viewing, setViewing] = useState<{ pick: DiscoverPick | null; open: boolean }>({ pick: null, open: false });

  const byKey = new Map(state.rows.flatMap((r) => r.picks.map((p) => [p.key, p])));
  const setPickBusy = (key: string, on: boolean) =>
    setBusy((b) => {
      const next = new Set(b);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  const openEntry = (entryId: number) => navigate({ to: "/library/$entryId", params: { entryId: String(entryId) } });

  // Games not out yet can't be played: they go on the wishlist.
  const add = (pick: DiscoverPick, status: "backlog" | "wishlist" | "completed" = pick.comingSoon ? "wishlist" : "backlog") => {
    if (pick.igdbId == null) return;
    setPickBusy(pick.key, true);
    addPick.mutate(
      { igdbId: pick.igdbId, key: pick.key, status },
      {
        onSuccess: (entry) => {
          setViewing((v) => ({ ...v, open: false }));
          toast({
            text:
              status === "completed"
                ? `Added ${entry.game.title} as completed`
                : status === "wishlist"
                  ? `Added ${entry.game.title} to your wishlist`
                  : `Added ${entry.game.title} to your backlog`,
            action: { label: "Open", onClick: () => void openEntry(entry.id) },
          });
        },
        onError: (err) => toast({ text: err.message }),
        onSettled: () => setPickBusy(pick.key, false),
      },
    );
  };

  const queueUp = (pick: DiscoverPick) => {
    const entryId = pick.entryId;
    if (entryId == null) return;
    setPickBusy(pick.key, true);
    queue.mutate(
      { entryId },
      {
        onSuccess: () => {
          void qc.invalidateQueries({ queryKey: keys.discover });
          toast({
            text: `Added ${pick.title} to Up next`,
            action: {
              label: "Undo",
              onClick: () => unqueue.mutate(entryId, { onSuccess: () => void qc.invalidateQueries({ queryKey: keys.discover }) }),
            },
          });
        },
        onError: (err) => toast({ text: err.message }),
        onSettled: () => setPickBusy(pick.key, false),
      },
    );
  };

  const doHide = (pick: DiscoverPick, choice: Omit<HidePick, "key">) => {
    hide.mutate(
      { key: pick.key, ...choice },
      {
        onSuccess: () => {
          if (choice.reason === "played" && pick.entryId != null) {
            const entryId = pick.entryId;
            // Logging it (marked finished) sets it completed with a date.
            toast({ text: `Hid ${pick.title}`, action: { label: "Log it", onClick: () => actions.logSession({ entryId }) } });
          } else if (choice.reason === "played") {
            toast({ text: `Hid ${pick.title}`, action: { label: "Add as completed", onClick: () => add(pick, "completed") } });
          } else {
            toast({ text: `Hid ${pick.title}`, action: { label: "Undo", onClick: () => unhide.mutate(pick.key) } });
          }
        },
        onError: (err) => toast({ text: err.message }),
      },
    );
  };

  const suggestRows = state.rows.filter((r) => r.id !== "backlog");
  const needsRatings = state.lookups && state.rated < state.ratedNeeded;

  return (
    <div className="flex flex-col gap-8">
      {!state.lookups && (
        <Banner title="New picks need game lookups" action={{ label: "Settings", onClick: () => void navigate({ to: "/settings" }) }}>
          Turn on game lookups with your IGDB key to get picks of new games. Your backlog picks work without it.
        </Banner>
      )}
      {needsRatings && (
        <Banner
          title={`Rate ${state.ratedNeeded - state.rated} more game${state.ratedNeeded - state.rated === 1 ? "" : "s"} to unlock new picks`}
          action={{ label: "Library", onClick: () => void navigate({ to: "/library" }) }}
        >
          Discover learns your taste from your ratings ({state.rated} of {state.ratedNeeded} rated).
        </Banner>
      )}
      {state.error && (
        <Banner tone="warn" title="Couldn't refresh picks">
          {state.error}
        </Banner>
      )}

      {state.rows.map((row) => (
        <PickRow
          key={row.id}
          title={row.title}
          hint={rowHints[row.id]}
          picks={row.picks.map((p) => ({
            id: p.key,
            title: p.title,
            coverUrl: p.coverUrl,
            why: p.why,
            releaseYear: p.releaseYear,
            comingSoon: p.comingSoon,
            ...(p.comingSoon && p.entryId == null ? { actionLabel: "Wishlist", actionIcon: "star" as const } : {}),
          }))}
          busyIds={busy}
          actionLabel={row.id === "backlog" ? "Up next" : "Add"}
          actionIcon={row.id === "backlog" ? "queue" : "plus"}
          onAction={(p) => {
            const pick = byKey.get(p.id);
            if (pick) (row.id === "backlog" ? queueUp : add)(pick);
          }}
          onOpen={(p) => {
            const pick = byKey.get(p.id);
            if (!pick) return;
            if (pick.entryId != null) void openEntry(pick.entryId);
            else setViewing({ pick, open: true });
          }}
          onHide={(p) => setHiding({ pick: byKey.get(p.id) ?? null, open: true })}
        />
      ))}

      {state.refreshing && suggestRows.length === 0 && (
        <p role="status" className="rounded-xl bg-surface p-4 text-muted">Finding picks for you…</p>
      )}
      {state.rows.length === 0 && !state.refreshing && (
        <EmptyState icon="discover" title="Nothing to discover yet">
          <p>Picks show here once your backlog has games, or once you've rated a few games.</p>
        </EmptyState>
      )}

      <HidePickSheet
        pick={hiding.pick}
        open={hiding.open}
        onOpenChange={(open) => setHiding((h) => ({ ...h, open }))}
        onHide={(choice) => hiding.pick && doHide(hiding.pick, choice)}
      />
      <PickSheet
        pick={viewing.pick}
        open={viewing.open}
        onOpenChange={(open) => setViewing((v) => ({ ...v, open }))}
        adding={viewing.pick ? busy.has(viewing.pick.key) : false}
        onAdd={(p) => add(p)}
        onHide={(p) => setHiding({ pick: p, open: true })}
      />
    </div>
  );
}
