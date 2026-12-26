import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { daysAgoIso, type LibraryEntry } from "@zeta/shared";
import { Button, CountUp, formatMinutes, HeroSheet, NowPlayingHero, SectionHeader, StatBlock, UpNextStrip, useToast } from "@zeta/ui";
import { EmptyState } from "../components/EmptyState.tsx";
import { PartFailed, QueryView } from "../components/QueryView.tsx";
import { Section } from "../components/Section.tsx";
import { SessionList } from "../components/SessionList.tsx";
import { libraryQuery, timelineQuery } from "../lib/api.ts";
import { useAppActions } from "../lib/actions.tsx";
import { countsAsFinished, progressPercent, timeToBeatLabel, toSummary } from "../lib/games.ts";
import { useOpenGame } from "../lib/nav.ts";
import { sessionsMinutes } from "../lib/sessions.ts";
import { usePageTitle } from "../lib/usePageTitle.ts";
import { upNextOrder, useStartGame } from "../lib/upNext.ts";

/** Home: what I'm playing, a big "Log session", what's up next, recent log, quick stats. */
export function HomePage() {
  const library = useQuery(libraryQuery());
  const actions = useAppActions();
  usePageTitle("Home");

  return (
    <div className="flex flex-col gap-6">
      {/* The hero carries the wordmark; the heading is for screen readers. */}
      <h1 className="sr-only">Home</h1>
      <QueryView query={library} failed="Couldn't load your library">
        {(entries) =>
          entries.length ? (
            <Home entries={entries} />
          ) : (
            <EmptyState icon="home" title="Welcome to ZETA">
              <p>Add a game to start your backlog. What you're playing and what's up next will show here.</p>
              <Button variant="primary" icon="plus" className="mt-4" onClick={actions.addGame}>
                Add a game
              </Button>
            </EmptyState>
          )
        }
      </QueryView>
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
  const playing = entries.filter((e) => e.status === "playing").sort((a, b) => (b.startedOn ?? "").localeCompare(a.startedOn ?? "") || b.id - a.id);
  const queue = upNextOrder(entries);
  const open = useOpenGame();

  return (
    <div className="flex flex-col">
      <NowPlayingHero
        games={playing.map(toSummary)}
        onLog={(g) => actions.logSession({ entryId: Number(g.id) })}
        onOpen={(g) => open(g.id)}
        onOpenUpNext={() => navigate({ to: "/up-next" })}
        progressFor={(g) => {
          const e = byId.get(g.id);
          return e && progressPercent(e);
        }}
        metaFor={(g) => {
          const e = byId.get(g.id);
          return e ? [e.platforms.join(", "), timeToBeatLabel(e)].filter(Boolean).join(" · ") || null : null;
        }}
        overlap
        className="-mx-5 -mt-6 md:mx-0 md:mt-0 md:rounded-t-2xl"
      />
      <HeroSheet className="-mx-5 flex flex-col gap-8 px-5 md:mx-0 md:px-0">
        {playing.length === 0 && (
          <Button icon="play" className="self-start" onClick={() => actions.logSession()}>
            Log a session
          </Button>
        )}

        <UpNextStrip
          games={queue.map(toSummary)}
          onOpen={(g) => open(g.id)}
          onSeeAll={() => navigate({ to: "/up-next" })}
          starting={start.isPending}
          onStart={(g) =>
            start.mutate(Number(g.id), {
              onSuccess: () => toast({ text: `Now playing ${g.title}` }),
              onError: (err) => toast({ text: `Couldn't start ${g.title}: ${err.message}` }),
            })
          }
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
  const weekMinutes = week.data && sessionsMinutes(week.data);
  const year = new Date().getFullYear();
  const finishedThisYear = entries.filter((e) => countsAsFinished(e, year)).length;
  const backlog = entries.filter((e) => e.status === "backlog").length;
  return (
    <section aria-label="Quick stats" className="flex flex-col gap-3">
      <SectionHeader title="At a glance" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatBlock tone="accent" value={weekMinutes === undefined ? "—" : <CountUp value={weekMinutes} format={formatMinutes} />} label="Played this week" />
        <StatBlock value={<CountUp value={finishedThisYear} />} label={`Finished in ${year}`} />
        <StatBlock value={playing} label="Playing" />
        <StatBlock value={backlog} label="In backlog" />
      </div>
    </section>
  );
}

function RecentLog() {
  const recent = useQuery(timelineQuery({ limit: 5 }));
  const navigate = useNavigate();
  return (
    <Section title="Recent sessions" action={{ label: "See all", onClick: () => navigate({ to: "/log" }) }}>
      {recent.data?.length ? (
        <SessionList sessions={recent.data} showDate />
      ) : recent.isLoadingError ? (
        <PartFailed title="Couldn't load recent sessions" query={recent} />
      ) : (
        <p className="rounded-xl bg-surface p-4 text-muted">{recent.isPending ? "Loading…" : "No sessions yet. Tap “Log session” after you play."}</p>
      )}
    </Section>
  );
}
