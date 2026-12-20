import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { LibraryEntry } from "@zeta/shared";
import { Banner, Button, formatMinutes, GameRow, HeroSheet, NowPlayingHero, SectionHeader, StatBlock, UpNextStrip, useToast } from "@zeta/ui";
import { useEffect } from "react";
import { EmptyState } from "../components/EmptyState.tsx";
import { libraryQuery, timelineQuery } from "../lib/api.ts";
import { useAppActions } from "../lib/actions.tsx";
import { daysAgoIso, formatDate, progressPercent, timeToBeatLabel, toSummary } from "../lib/games.ts";
import { useStartGame } from "../lib/upNext.ts";

/** Home: what I'm playing, a big "Log session", what's up next, recent log, quick stats. */
export function HomePage() {
  const library = useQuery(libraryQuery());
  const actions = useAppActions();
  useEffect(() => {
    document.title = "Home · ZETA";
  }, []);

  return (
    <div className="flex flex-col gap-6">
      {/* The hero carries the wordmark; the heading is for screen readers. */}
      <h1 className="sr-only">Home</h1>
      {library.isPending ? (
        <p className="text-muted">Loading…</p>
      ) : library.isError ? (
        <EmptyState icon="warn" title="Couldn't load your library">{library.error.message}</EmptyState>
      ) : library.data.length === 0 ? (
        <EmptyState icon="home" title="Welcome to ZETA">
          <p>Add a game to start your backlog. What you're playing and what's up next will show here.</p>
          <Button variant="primary" icon="plus" className="mt-4" onClick={actions.addGame}>Add a game</Button>
        </EmptyState>
      ) : (
        <Home entries={library.data} />
      )}
    </div>
  );
}

function Home({ entries }: { entries: LibraryEntry[] }) {
  const navigate = useNavigate();
  const actions = useAppActions();
  const toast = useToast();
  const start = useStartGame();
  const byId = new Map(entries.map((e) => [String(e.id), e]));
  // Most recently started first.
  const playing = entries
    .filter((e) => e.status === "playing")
    .sort((a, b) => (b.startedOn ?? "").localeCompare(a.startedOn ?? "") || b.id - a.id);
  const queue = entries.filter((e) => e.upNextPosition != null).sort((a, b) => a.upNextPosition! - b.upNextPosition!);
  const open = (id: string) => navigate({ to: "/library/$entryId", params: { entryId: id } });

  return (
    <div className="flex flex-col">
      <NowPlayingHero
        games={playing.map(toSummary)}
        onLog={(g) => actions.logSession({ entryId: Number(g.id) })}
        onOpen={(g) => open(g.id)}
        onOpenUpNext={() => navigate({ to: "/up-next" })}
        progressFor={(g) => progressPercent(byId.get(g.id)!)}
        metaFor={(g) => {
          const e = byId.get(g.id)!;
          return [e.platforms.join(", "), timeToBeatLabel(e)].filter(Boolean).join(" · ") || null;
        }}
        overlap
        className="-mx-5 -mt-6 md:mx-0 md:mt-0 md:rounded-t-2xl"
      />
      <HeroSheet className="-mx-5 flex flex-col gap-8 px-5 md:mx-0 md:px-0">
        {playing.length === 0 && (
          <Button icon="play" className="self-start" onClick={() => actions.logSession()}>Log a session</Button>
        )}

        <UpNextStrip
          games={queue.map(toSummary)}
          onOpen={(g) => open(g.id)}
          onSeeAll={() => navigate({ to: "/up-next" })}
          onStart={(g) => start.mutate(Number(g.id), { onSuccess: () => toast({ text: `Now playing ${g.title}` }) })}
        />

        <QuickStats entries={entries} playing={playing.length} />
        <RecentLog />
      </HeroSheet>
    </div>
  );
}

function QuickStats({ entries, playing }: { entries: LibraryEntry[]; playing: number }) {
  // The last 7 days, today included.
  const week = useQuery(timelineQuery({ from: daysAgoIso(6), limit: 500 }));
  const weekMinutes = week.data?.reduce((sum, s) => sum + (s.minutes ?? 0), 0);
  const year = String(new Date().getFullYear());
  const finishedThisYear = entries.filter((e) => e.status === "completed" && e.finishedOn?.startsWith(year)).length;
  const backlog = entries.filter((e) => e.status === "backlog").length;
  return (
    <section aria-label="Quick stats" className="flex flex-col gap-3">
      <SectionHeader title="At a glance" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatBlock tone="accent" value={weekMinutes === undefined ? "—" : formatMinutes(weekMinutes)} label="Played this week" />
        <StatBlock value={finishedThisYear} label={`Finished in ${year}`} />
        <StatBlock value={playing} label="Playing" />
        <StatBlock value={backlog} label="In backlog" />
      </div>
    </section>
  );
}

function RecentLog() {
  const recent = useQuery(timelineQuery({ limit: 5 }));
  const actions = useAppActions();
  const navigate = useNavigate();
  return (
    <section aria-label="Recent sessions" className="flex flex-col gap-3">
      <SectionHeader title="Recent sessions" action={{ label: "See all", onClick: () => navigate({ to: "/log" }) }} />
      {recent.data?.length ? (
        <ul className="flex flex-col divide-y divide-line rounded-xl bg-surface px-4">
          {recent.data.map((s) => (
            <li key={s.id}>
              <GameRow
                variant="session"
                game={{ id: String(s.entryId), title: s.game.title, coverUrl: s.game.coverUrl, status: "playing" }}
                minutes={s.minutes ?? undefined}
                trailing={s.minutes == null ? <span className="text-muted">—</span> : undefined}
                subtitle={[formatDate(s.playedOn), s.finished && "Finished", s.note].filter(Boolean).join(" · ")}
                onPress={() => actions.logSession({ session: s })}
              />
            </li>
          ))}
        </ul>
      ) : recent.isError ? (
        <Banner tone="warn" title="Couldn't load recent sessions">{recent.error.message}</Banner>
      ) : (
        <p className="rounded-xl bg-surface p-4 text-muted">
          {recent.isPending ? "Loading…" : "No sessions yet. Tap “Log session” after you play."}
        </p>
      )}
    </section>
  );
}
