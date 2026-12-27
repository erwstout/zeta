import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { completedIn, type LibraryEntry, type PlaytimeStats } from "@zeta/shared";
import { Art, BarChart, Button, ChipGroup, formatMinutes, GameCover, RankRow, StatHero } from "@zeta/ui";
import { useState } from "react";
import { EmptyState } from "../components/EmptyState.tsx";
import { ManageFinishedSheet } from "../components/ManageFinishedSheet.tsx";
import { Page } from "../components/Page.tsx";
import { QueryView } from "../components/QueryView.tsx";
import { Section } from "../components/Section.tsx";
import { useAppActions } from "../lib/actions.tsx";
import { libraryQuery, playtimeQuery } from "../lib/api.ts";
import { formatDate, plural } from "../lib/format.ts";
import { countedSteamMinutes, playedOnSteam, toSummary } from "../lib/games.ts";
import { useOpenGame } from "../lib/nav.ts";
import { backlogStats, type Period, periodStats, type RankedGroup, type Stats, statYears } from "../lib/stats.ts";

/** Past 100 hours the minutes are noise. */
const bigTime = (minutes: number) => (minutes >= 6000 ? `${Math.round(minutes / 60).toLocaleString()}h` : formatMinutes(minutes));

/** Stats: time played, where it went, and what I finished, for a year or all time. */
export function StatsPage() {
  const library = useQuery(libraryQuery());
  const playtime = useQuery(playtimeQuery());
  const both = {
    data: library.data && playtime.data && { entries: library.data, playtime: playtime.data },
    error: library.error ?? playtime.error,
    refetch: () => Promise.all([library.refetch(), playtime.refetch()]),
  };
  return (
    <Page title="Stats">
      <QueryView query={both} failed="Couldn't load your stats">
        {(data) => <Loaded {...data} />}
      </QueryView>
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

  if (!playtime.months.length && !entries.some((e) => e.earlier || countedSteamMinutes(e) || e.status === "completed")) {
    return (
      <EmptyState icon="stats" title="No stats yet">
        <p>Your playtime and finished games show here once you log a session.</p>
        {entries.length ? (
          <Button variant="primary" icon="play" className="mt-4" onClick={() => actions.logSession()}>
            Log a session
          </Button>
        ) : (
          <Button variant="primary" icon="plus" className="mt-4" onClick={actions.addGame}>
            Add a game
          </Button>
        )}
      </EmptyState>
    );
  }

  const years = statYears(entries, playtime, thisYear);
  // A year from a link may have nothing in it: still show it as picked.
  if (period !== "all" && !years.includes(period)) years.push(period);
  years.sort((a, b) => b - a);
  const played = stats.sessions > 0 || stats.minutes > 0;
  // Steam hours with no day, from before the sync could put them in the play log.
  const undated = entries.some(playedOnSteam);
  const show = (next: Period) => void navigate({ to: "/stats", search: next === thisYear ? {} : { year: next }, replace: true, resetScroll: false });

  return (
    <>
      <ChipGroup
        aria-label="Period"
        value={String(period)}
        onChange={(v) => show(v === "all" ? "all" : Number(v))}
        options={[...years.map((y) => ({ value: String(y), label: String(y) })), { value: "all", label: "All time" }]}
      />
      {played ? (
        <Headline stats={stats} period={period} />
      ) : (
        <EmptyState icon="clock" title={period === "all" ? "No playtime yet" : `Nothing logged in ${period}`}>
          <p>Sessions you log show here.</p>
          {period !== "all" && undated ? (
            <Button variant="primary" icon="stats" className="mt-4" onClick={() => show("all")}>
              See all time
            </Button>
          ) : (
            <Button variant="primary" icon="play" className="mt-4" onClick={() => actions.logSession()}>
              Log a session
            </Button>
          )}
        </EmptyState>
      )}
      {period !== "all" && undated && (
        <p className="text-small text-muted">Steam hours from before playtime sync have no day, so they only count in All time.</p>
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
        <Finished
          key={`finished-${period}`}
          entries={stats.finished}
          period={period}
          manageable={period !== "all" && entries.some((e) => completedIn(e, period))}
        />
        <BacklogNow entries={entries} />
      </div>
    </>
  );
}

function Headline({ stats, period }: { stats: Stats; period: Period }) {
  const open = useOpenGame();
  const top = stats.games[0];
  const counts = [
    stats.sessions > 0 && stats.minutes > 0 && plural(stats.sessions, "session"),
    stats.days > 0 && plural(stats.days, "day"),
    plural(stats.gamesPlayed, "game"),
  ];
  // What the big number leaves out, or takes in from elsewhere.
  const notes = [
    stats.earlierMinutes > 0 && `Includes ${bigTime(stats.earlierMinutes)} from before ZETA.`,
    stats.steamMinutes > 0 && `Includes ${bigTime(stats.steamMinutes)} only Steam counted.`,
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
        onOpenGame={(g) => open(g.id)}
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
  const openGame = useOpenGame();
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
                        leading={<Art src={game.coverUrl} title={game.title} seed={game.artSeed} shape="square" width={40} />}
                        onPress={() => openGame(entry.id)}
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

/** Covers shown before "Show all". */
const SHELF = 24;

/** Finished games as a shelf of covers: the count you can see. */
function Finished({ entries, period, manageable }: { entries: LibraryEntry[]; period: Period; manageable: boolean }) {
  const openGame = useOpenGame();
  const [managing, setManaging] = useState(false);
  const [open, setOpen] = useState(false);
  const title = period === "all" ? "Finished" : `Finished in ${period}`;
  return (
    <Section
      title={entries.length ? `${title} · ${entries.length}` : title}
      // Also when every game is left out: this is the way to bring them back.
      action={manageable ? { label: "Manage", onClick: () => setManaging(true) } : undefined}
    >
      {entries.length === 0 ? (
        <p className="text-muted">No finished games{period === "all" ? " yet" : ` in ${period}`}.</p>
      ) : (
        <ul className="-mx-5 flex gap-3 overflow-x-auto px-5 pb-1 md:mx-0 md:flex-wrap md:gap-4 md:px-0">
          {entries.slice(0, open ? undefined : SHELF).map((e) => (
            <li key={e.id} className="shrink-0">
              <GameCover
                game={toSummary(e)}
                width={104}
                onPress={(g) => openGame(g.id)}
                footer={e.finishedOn && <span className="block text-small text-muted">{formatDate(e.finishedOn)}</span>}
              />
            </li>
          ))}
        </ul>
      )}
      {entries.length > SHELF && (
        <Button size="sm" className="self-start" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Show less" : `Show all ${entries.length}`}
        </Button>
      )}
      {managing && period !== "all" && <ManageFinishedSheet year={period} onClose={() => setManaging(false)} />}
    </Section>
  );
}

/** The backlog today, whatever the period. */
function BacklogNow({ entries }: { entries: LibraryEntry[] }) {
  const navigate = useNavigate();
  const { count, timed, minutesLeft } = backlogStats(entries);
  const time =
    timed > 0 && `About ${bigTime(minutesLeft)} to beat ${timed === count ? (count === 1 ? "it" : "them all") : `the ${timed} with a time to beat`}.`;
  return (
    <Section title="Backlog now" action={count ? { label: "Open", onClick: () => navigate({ to: "/library", search: { status: "backlog" } }) } : undefined}>
      <div className="flex items-center gap-5 rounded-xl bg-surface p-4 md:p-5">
        <div className="shrink-0 font-display text-display-xl font-extrabold tabular-nums">{count.toLocaleString()}</div>
        <p className="text-muted">
          {count === 0 ? "Your backlog is clear." : `${count === 1 ? "Game" : "Games"} waiting.`} {time}
        </p>
      </div>
    </Section>
  );
}
