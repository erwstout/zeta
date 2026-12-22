import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import type { LibraryEntry, PlaytimeStats } from "@zeta/shared";
import { Art, BarChart, Button, ChipGroup, formatMinutes, GameCover, RankRow, SectionHeader, StatHero } from "@zeta/ui";
import { type ReactNode, useState } from "react";
import { EmptyState } from "../components/EmptyState.tsx";
import { Page } from "../components/Page.tsx";
import { useAppActions } from "../lib/actions.tsx";
import { libraryQuery, playtimeQuery } from "../lib/api.ts";
import { formatDate, toSummary } from "../lib/games.ts";
import { backlogStats, type Period, periodStats, type RankedGroup, type Stats, statYears } from "../lib/stats.ts";

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** Past 100 hours the minutes are noise. */
const bigTime = (minutes: number) => (minutes >= 6000 ? `${Math.round(minutes / 60).toLocaleString()}h` : formatMinutes(minutes));

/** Stats: time played, where it went, and what I finished, for a year or all time. */
export function StatsPage() {
  const library = useQuery(libraryQuery());
  const playtime = useQuery(playtimeQuery());
  const failed = library.error ?? playtime.error;
  return (
    <Page title="Stats">
      {failed ? (
        <EmptyState icon="warn" title="Couldn't load your stats">{failed.message}</EmptyState>
      ) : !library.data || !playtime.data ? (
        <p className="text-muted">Loading…</p>
      ) : (
        <Loaded entries={library.data} playtime={playtime.data} />
      )}
    </Page>
  );
}

function Loaded({ entries, playtime }: { entries: LibraryEntry[]; playtime: PlaytimeStats }) {
  const { year } = useSearch({ from: "/stats" });
  const navigate = useNavigate();
  const actions = useAppActions();
  const thisYear = new Date().getFullYear();
  const period: Period = year ?? thisYear;
  const stats = periodStats(entries, playtime, period);

  if (!playtime.months.length && !entries.some((e) => e.earlier || e.status === "completed")) {
    return (
      <EmptyState icon="stats" title="No stats yet">
        <p>Your playtime and finished games show here once you log a session.</p>
        {entries.length ? (
          <Button variant="primary" icon="play" className="mt-4" onClick={() => actions.logSession()}>Log a session</Button>
        ) : (
          <Button variant="primary" icon="plus" className="mt-4" onClick={actions.addGame}>Add a game</Button>
        )}
      </EmptyState>
    );
  }

  const years = statYears(entries, playtime, thisYear);
  // A year from a link may have nothing in it: still show it as picked.
  if (period !== "all" && !years.includes(period)) years.push(period);
  years.sort((a, b) => b - a);
  const played = stats.sessions > 0 || stats.minutes > 0;

  return (
    <>
      <ChipGroup
        aria-label="Period"
        value={String(period)}
        onChange={(v) => {
          const next = v === "all" ? "all" : Number(v);
          void navigate({ to: "/stats", search: next === thisYear ? {} : { year: next }, replace: true, resetScroll: false });
        }}
        options={[...years.map((y) => ({ value: String(y), label: String(y) })), { value: "all", label: "All time" }]}
      />
      {played ? (
        <Headline stats={stats} period={period} />
      ) : (
        <EmptyState icon="clock" title={period === "all" ? "No playtime yet" : `Nothing logged in ${period}`}>
          <p>Sessions you log show here.</p>
          <Button variant="primary" icon="play" className="mt-4" onClick={() => actions.logSession()}>Log a session</Button>
        </EmptyState>
      )}
      <div className="flex flex-col gap-8 pt-2">
        {(stats.bars.some((b) => b.value > 0) || stats.games.length > 0) && (
          <div className="grid gap-8 lg:grid-cols-2">
            {stats.bars.some((b) => b.value > 0) && (
              <Section title={`Playtime by ${stats.barsBy}`}>
                <div className="flex flex-1 flex-col rounded-xl bg-surface p-4 md:p-5">
                  <BarChart key={period} title={`Playtime by ${stats.barsBy}`} bars={stats.bars} format={formatMinutes} className="flex-1" />
                </div>
              </Section>
            )}
            {stats.games.length > 0 && <Breakdown key={period} stats={stats} />}
          </div>
        )}
        <Finished entries={stats.finished} period={period} />
        <BacklogNow entries={entries} stats={stats} period={period} />
      </div>
    </>
  );
}

function Section({ title, action, children }: { title: string; action?: { label: string; onClick: () => void }; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-3">
      <SectionHeader title={title} action={action} />
      {children}
    </section>
  );
}

function Headline({ stats, period }: { stats: Stats; period: Period }) {
  const navigate = useNavigate();
  const top = stats.games[0];
  const counts = [
    stats.sessions > 0 && stats.minutes > 0 && plural(stats.sessions, "session"),
    stats.days > 0 && plural(stats.days, "day"),
    plural(stats.gamesPlayed, "game"),
  ];
  // What the big number leaves out, or takes in from elsewhere.
  const notes = [
    stats.earlierMinutes > 0 && `Includes ${bigTime(stats.earlierMinutes)} from before ZETA.`,
    stats.untimed > 0 && `${plural(stats.untimed, "session has", "sessions have")} no time logged.`,
  ].filter(Boolean);
  return (
    <div className="flex flex-col gap-2">
      <StatHero
        label={period === "all" ? "Played, all time" : `Played in ${period}`}
        // With no times logged, the sessions are the number.
        value={stats.minutes > 0 ? bigTime(stats.minutes) : plural(stats.sessions, "session")}
        meta={counts.filter(Boolean).join(" · ")}
        game={top && toSummary(top.entry)}
        gameLabel={top && `Most played · ${bigTime(top.minutes)}`}
        onOpenGame={(g) => navigate({ to: "/library/$entryId", params: { entryId: g.id } })}
      />
      {notes.length > 0 && <p className="text-small text-muted">{notes.join(" ")}</p>}
    </div>
  );
}

const TOP = 5;
const views = [
  { value: "games", label: "Games" },
  { value: "platforms", label: "Platforms" },
  { value: "genres", label: "Genres" },
] as const;
type View = (typeof views)[number]["value"];

/** Where the time went: the same hours by game, platform or genre. */
function Breakdown({ stats }: { stats: Stats }) {
  const navigate = useNavigate();
  const [view, setView] = useState<View>("games");
  const [open, setOpen] = useState(false);
  const total = stats[view].length;
  const top = stats[view][0]?.minutes ?? 0;
  const limit = open ? total : TOP;
  const groupRow = (g: RankedGroup) => (
    <li key={g.name}>
      <RankRow title={g.name} subtitle={plural(g.games, "game")} value={bigTime(g.minutes)} fraction={g.minutes / top} />
    </li>
  );
  const shared = view !== "games" && stats[view].reduce((sum, g) => sum + g.minutes, 0) > stats.minutes;
  return (
    <Section title="Where the time went">
      <div className="flex flex-1 flex-col gap-3 rounded-xl bg-surface p-4 md:p-5">
        <ChipGroup
          wrap
          aria-label="Show by"
          value={view}
          onChange={(v) => {
            setView(v);
            setOpen(false);
          }}
          options={views}
        />
        {total === 0 ? (
          <p className="text-muted">None of these games have a {view === "platforms" ? "platform" : "genre"} set.</p>
        ) : (
          <ol className="flex flex-col">
            {view === "games"
              ? stats.games.slice(0, limit).map(({ entry, minutes }) => {
                  const game = toSummary(entry);
                  return (
                    <li key={entry.id}>
                      <RankRow
                        title={game.title}
                        value={bigTime(minutes)}
                        fraction={minutes / top}
                        // Hidden: the row already names the game.
                        leading={<span aria-hidden className="shrink-0"><Art src={game.coverUrl} title={game.title} seed={game.artSeed} shape="square" width={40} /></span>}
                        onPress={() => navigate({ to: "/library/$entryId", params: { entryId: game.id } })}
                      />
                    </li>
                  );
                })
              : stats[view].slice(0, limit).map(groupRow)}
          </ol>
        )}
        {shared && <p className="text-small text-muted">A game with more than one {view === "platforms" ? "platform" : "genre"} counts in each.</p>}
        {total > TOP && (
          <Button size="sm" className="self-start" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Show less" : `Show all ${total}`}
          </Button>
        )}
      </div>
    </Section>
  );
}

/** Covers shown before "See all". */
const SHELF = 24;

/** Finished games as a shelf of covers: the count you can see. */
function Finished({ entries, period }: { entries: LibraryEntry[]; period: Period }) {
  const navigate = useNavigate();
  const title = period === "all" ? "Finished" : `Finished in ${period}`;
  return (
    <Section
      title={entries.length ? `${title} · ${entries.length}` : title}
      action={entries.length > SHELF ? { label: "See all", onClick: () => navigate({ to: "/library", search: { status: "completed" } }) } : undefined}
    >
      {entries.length === 0 ? (
        <p className="text-muted">No finished games{period === "all" ? " yet" : ` in ${period}`}.</p>
      ) : (
        <ul className="-mx-5 flex gap-3 overflow-x-auto px-5 pb-1 md:mx-0 md:flex-wrap md:gap-4 md:px-0">
          {entries.slice(0, SHELF).map((e) => (
            <li key={e.id} className="shrink-0">
              <GameCover
                game={toSummary(e)}
                width={104}
                onPress={(g) => navigate({ to: "/library/$entryId", params: { entryId: g.id } })}
                footer={e.finishedOn && <span className="block text-small text-muted">{formatDate(e.finishedOn)}</span>}
              />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** The backlog today, whatever the period, and which way it moved in it. */
function BacklogNow({ entries, stats, period }: { entries: LibraryEntry[]; stats: Stats; period: Period }) {
  const navigate = useNavigate();
  const { count, timed, minutesLeft } = backlogStats(entries);
  const time = timed > 0 && `About ${bigTime(minutesLeft)} to beat ${timed === count ? (count === 1 ? "it" : "them all") : `the ${timed} with a time to beat`}.`;
  const moved = period !== "all" && (stats.added > 0 || stats.finished.length > 0) && `In ${period} you added ${plural(stats.added, "game")} and finished ${stats.finished.length}.`;
  return (
    <Section
      title="Backlog now"
      action={count ? { label: "Open", onClick: () => navigate({ to: "/library", search: { status: "backlog" } }) } : undefined}
    >
      <div className="flex items-center gap-5 rounded-xl bg-surface p-4 md:p-5">
        <div className="shrink-0 font-display text-display-xl font-extrabold tabular-nums">{count.toLocaleString()}</div>
        <p className="text-muted">
          {count === 0 ? "Your backlog is clear." : `${count === 1 ? "Game" : "Games"} waiting.`} {[time, moved].filter(Boolean).join(" ")}
        </p>
      </div>
    </Section>
  );
}
