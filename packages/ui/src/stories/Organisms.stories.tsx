import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button } from "../components/atoms/Button";
import { TextInput } from "../components/atoms/TextInput";
import { DurationStepper } from "../components/molecules/DurationStepper";
import { OptionCard } from "../components/molecules/OptionCard";
import { AppNav, type NavDestination } from "../components/organisms/AppNav";
import { ImportReview, type ImportItem } from "../components/organisms/ImportReview";
import { BulkBar, LibraryGrid } from "../components/organisms/LibraryGrid";
import { LibraryToolbar, type LibraryView, type StatusFilter } from "../components/organisms/LibraryToolbar";
import { FinishMoment } from "../components/organisms/FinishMoment";
import { HeroSheet } from "../components/organisms/HeroSheet";
import { GameHero, NowPlayingHero } from "../components/organisms/NowPlayingHero";
import { QueueCard } from "../components/organisms/QueueCard";
import { SetupStep } from "../components/organisms/SetupStep";
import { ScreenshotRow } from "../components/organisms/ScreenshotRow";
import { Sheet } from "../components/organisms/Sheet";
import { StatHero } from "../components/organisms/StatHero";
import { UpNextStrip } from "../components/organisms/UpNextStrip";
import { ChipGroup } from "../components/molecules/ChipGroup";
import { PickRow } from "../components/organisms/PickRow";
import { FeaturedPick } from "../components/organisms/FeaturedPick";
import { RandomPick } from "../components/organisms/RandomPick";
import { formatMinutes } from "../lib/format";
import { landedReel, restingReel, spinReel } from "../lib/reel";
import { PickGrid } from "../components/organisms/PickGrid";
import { Icon } from "../components/atoms/Icon";
import { GenreTile, YearTile } from "../components/molecules/GenreTile";
import { TabRow, TabRowButton } from "../components/molecules/TabRow";
import { PickTile } from "../components/molecules/PickTile";
import { sampleGames } from "./fixtures";

const meta: Meta = { title: "Organisms" };
export default meta;

const playing = sampleGames.filter((g) => g.status === "playing");
const queue = sampleGames.filter((g) => g.queuePosition).sort((a, b) => a.queuePosition! - b.queuePosition!);

export const Home: StoryObj = {
  render: function Render() {
    const [nav, setNav] = useState<NavDestination>("home");
    const [open, setOpen] = useState(false);
    const [mins, setMins] = useState(60);
    return (
      <div className="-m-5 flex min-h-dvh">
        <AppNav active={nav} onNavigate={setNav} onAdd={() => {}} />
        <main className="mx-auto w-full max-w-xl pb-32">
          <NowPlayingHero games={playing} onLog={() => setOpen(true)} progressFor={() => 62} overlap />
          <HeroSheet>
            <UpNextStrip games={queue} onStart={() => {}} onSeeAll={() => setNav("queue")} className="px-5" />
          </HeroSheet>
        </main>
        <Sheet
          open={open}
          onOpenChange={setOpen}
          title="Log a session"
          footer={
            <Button variant="primary" block onClick={() => setOpen(false)}>
              Save session
            </Button>
          }
        >
          <div className="flex flex-col gap-4">
            <DurationStepper minutes={mins} onChange={setMins} />
            <TextInput placeholder="e.g. Beat chapter 3" aria-label="Note" />
          </div>
        </Sheet>
      </div>
    );
  },
};

export const FinishedAGame: StoryObj = {
  render: function Render() {
    const [open, setOpen] = useState(true);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Finish it</Button>
        <FinishMoment
          game={sampleGames[0]!}
          open={open}
          onOpenChange={setOpen}
          stats={[
            { label: "Played", value: 1430, from: 0, format: formatMinutes },
            { label: "Finished in 2026", value: 8, from: 7 },
          ]}
        />
      </>
    );
  },
};

export const NowPlayingEmpty: StoryObj = {
  render: () => (
    <div className="-m-5 max-w-xl">
      <NowPlayingHero games={[]} onLog={() => {}} onOpenUpNext={() => {}} />
    </div>
  ),
};

export const GamePage: StoryObj = {
  render: () => (
    <div className="-m-5 max-w-xl">
      <GameHero game={sampleGames[0]!} onBack={() => {}} overlap />
      <HeroSheet className="px-5 pb-6">
        <p className="text-muted">Details slide up over the hero like a sheet.</p>
      </HeroSheet>
    </div>
  ),
};

/** Scroll: the hero stays put, the sheet slides over it, and the title moves into the top bar. */
export const GamePageCollapsing: StoryObj = {
  render: () => (
    <div className="-m-5 max-w-xl">
      <GameHero game={sampleGames[0]!} onBack={() => {}} overlap collapse />
      <HeroSheet className="flex flex-col gap-4 px-5 pb-6">
        {Array.from({ length: 30 }, (_, i) => `Details row ${i + 1}`).map((row) => (
          <p key={row} className="text-muted">
            {row}
          </p>
        ))}
      </HeroSheet>
    </div>
  ),
};

/** Desktop layout: the hero is a card with square bottom corners, so the sheet's corners sit on the art. */
export const GamePageDesktop: StoryObj = {
  render: () => (
    <div className="mx-auto max-w-5xl p-10">
      <GameHero game={sampleGames[0]!} onBack={() => {}} overlap className="rounded-t-2xl" />
      <HeroSheet className="pb-6">
        <p className="text-muted">Details slide up over the hero like a sheet.</p>
      </HeroSheet>
    </div>
  ),
};

export const UpNext: StoryObj = {
  render: function Render() {
    const [items, setItems] = useState(queue);
    const move = (id: string, dir: "up" | "down") =>
      setItems((xs) => {
        const i = xs.findIndex((x) => x.id === id);
        const j = dir === "up" ? i - 1 : i + 1;
        const next = [...xs];
        [next[i], next[j]] = [next[j]!, next[i]!];
        return next;
      });
    return (
      <div className="flex max-w-xl flex-col gap-3">
        {items.map((g, i) => (
          <QueueCard key={g.id} game={g} position={i + 1} total={items.length} onMove={(game, d) => move(game.id, d)} onStart={() => {}} />
        ))}
      </div>
    );
  },
};

export const Library: StoryObj = {
  render: function Render() {
    const [q, setQ] = useState("");
    const [status, setStatus] = useState<StatusFilter>("all");
    const [view, setView] = useState<LibraryView>("grid");
    const [sort, setSort] = useState("recent");
    const [selecting, setSelecting] = useState(false);
    const [sel, setSel] = useState<Set<string>>(new Set());
    const games = sampleGames.filter((g) => (status === "all" || g.status === status) && g.title.toLowerCase().includes(q.toLowerCase()));
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-5 pb-24">
        <LibraryToolbar
          query={q}
          onQueryChange={setQ}
          status={status}
          onStatusChange={setStatus}
          counts={{ all: sampleGames.length }}
          sort={sort}
          onSortChange={setSort}
          sortOptions={[
            { value: "recent", label: "Recently played" },
            { value: "az", label: "A–Z" },
          ]}
          view={view}
          onViewChange={setView}
          onSelectMode={() => setSelecting(true)}
        />
        <LibraryGrid
          games={games}
          view={view}
          selecting={selecting}
          selectedIds={sel}
          onToggleSelect={(g) =>
            setSel((s) => {
              const n = new Set(s);
              n.has(g.id) ? n.delete(g.id) : n.add(g.id);
              return n;
            })
          }
        />
        {selecting && (
          <BulkBar
            count={sel.size}
            onChangeStatus={() => {}}
            onAddToUpNext={() => {}}
            onDelete={() => {}}
            onCancel={() => {
              setSelecting(false);
              setSel(new Set());
            }}
          />
        )}
      </div>
    );
  },
};

export const Setup: StoryObj = {
  render: function Render() {
    const [step, setStep] = useState(0);
    const [opt, setOpt] = useState("fresh");
    const [items, setItems] = useState<ImportItem[]>(sampleGames.slice(0, 5).map((game) => ({ game, include: true })));
    return (
      <div className="-m-5">
        <SetupStep
          step={step}
          total={2}
          title={step === 0 ? "Welcome to ZETA" : "Review your import"}
          description={step === 0 ? "Your backlog, on your own server." : "Pick what to add and set each status."}
          onNext={() => setStep((s) => Math.min(1, s + 1))}
          onBack={() => setStep(0)}
          onSkip={() => {}}
          nextLabel={step === 0 ? "Continue" : "Add games"}
        >
          {step === 0 ? (
            <div role="radiogroup" aria-label="How to start" className="flex flex-col gap-2">
              <OptionCard icon="plus" title="Start fresh" selected={opt === "fresh"} onSelect={() => setOpt("fresh")} />
              <OptionCard icon="import" title="Import a list" selected={opt === "import"} onSelect={() => setOpt("import")} />
            </div>
          ) : (
            <ImportReview
              items={items}
              onToggle={(id, include) => setItems((xs) => xs.map((x) => (x.game.id === id ? { ...x, include } : x)))}
              onStatusChange={(id, status) => setItems((xs) => xs.map((x) => (x.game.id === id ? { ...x, game: { ...x.game, status } } : x)))}
            />
          )}
        </SetupStep>
      </div>
    );
  },
};

const whys = [
  "About 6 hours to beat",
  "Because you rated Hades 5 stars",
  "You like Roguelike and Fantasy",
  "New from Supergiant Games",
  "In your backlog since Mar 2024",
];

export const DiscoverRows: StoryObj = {
  render: function Render() {
    const [hidden, setHidden] = useState<string[]>([]);
    const picks = sampleGames
      .filter((g) => !hidden.includes(g.id))
      .map((g, i) => ({ id: g.id, title: g.title, coverUrl: g.coverUrl, why: whys[i % whys.length]!, comingSoon: i === 2 }));
    return (
      <div className="flex max-w-3xl flex-col gap-8">
        <PickRow
          title="From your backlog"
          picks={picks.slice(0, 4)}
          actionLabel="Up next"
          actionIcon="queue"
          onAction={() => {}}
          onOpen={() => {}}
          onHide={(p) => setHidden((h) => [...h, p.id])}
        />
        <PickRow
          title="Series and studios"
          picks={picks}
          actionLabel="Add"
          onAction={() => {}}
          onOpen={() => {}}
          onHide={(p) => setHidden((h) => [...h, p.id])}
          busyIds={new Set([picks[0]?.id ?? ""])}
        />
        {/* With controls that change the picks, and with nothing to show. */}
        <PickRow
          title="Finish this weekend"
          controls={
            <ChipGroup
              aria-label="Free time"
              options={[
                { value: "5", label: "5h" },
                { value: "10", label: "10h" },
              ]}
              value="5"
              onChange={() => {}}
            />
          }
          empty="Nothing fits in 5h. Try more time."
          picks={[]}
          actionLabel="Play"
          onAction={() => {}}
          onOpen={() => {}}
        />
        {/* On a game's page: no Hide, and a quieter button for games I own. */}
        <PickRow
          title="Related games"
          picks={picks.map((p, i) => ({
            ...p,
            why: "Same series · 2020",
            ...(i === 1 && { actionLabel: "In library", actionIcon: "check" as const, actionVariant: "ghost" as const }),
          }))}
          actionLabel="Add"
          onAction={() => {}}
          onOpen={() => {}}
        />
      </div>
    );
  },
};

export const DiscoverFiltered: StoryObj = {
  render: function Render() {
    const [genre, setGenre] = useState<string | null>("Role-playing");
    const [year, setYear] = useState("2012");
    const picks = sampleGames.map((g, i) => ({ id: g.id, title: g.title, coverUrl: g.coverUrl, why: whys[i % whys.length]!, releaseYear: 2025 }));
    const best = sampleGames[0]!;
    return (
      <div className="flex max-w-5xl flex-col gap-8">
        <TabRow
          aria-label="Genre"
          options={[
            { value: null, label: "For you" },
            { value: "Role-playing", label: "Role-playing" },
            { value: "Adventure", label: "Adventure" },
            { value: "Shooter", label: "Shooter", empty: "no picks" },
            { value: "Indie", label: "Indie" },
          ]}
          value={genre}
          onChange={setGenre}
          end={
            <TabRowButton onClick={() => {}}>
              <Icon name="grid" size={16} />
              All genres
            </TabRowButton>
          }
        />
        <FeaturedPick
          title={best.title}
          coverUrl={best.coverUrl}
          heroUrl={best.heroUrl}
          meta="2025 · Role-playing · Fantasy"
          why="Because you rated Hades 5 stars"
          summary="A god-like rogue-like dungeon crawler that combines the best aspects of Supergiant's critically acclaimed titles."
          actionLabel="Add to backlog"
          onAction={() => {}}
          onOpen={() => {}}
          onHide={() => {}}
        />
        <div className="flex gap-3 overflow-x-auto">
          {picks.slice(0, 3).map((p) => (
            <PickTile key={p.id} pick={p} actionLabel="Up next" onAction={() => {}} onOpen={() => {}} onHide={() => {}} />
          ))}
        </div>
        <PickGrid title="More matches" picks={picks} actionLabel="Add" onAction={() => {}} onOpen={() => {}} onHide={() => {}} />
        <div className="grid max-w-md grid-cols-2 gap-3">
          {["Role-playing", "Adventure", "Shooter", "Indie"].map((name, i) => (
            <GenreTile
              key={name}
              name={name}
              count={30 - i * 7}
              covers={sampleGames.slice(i, i + 3).map((g) => ({ title: g.title, url: g.coverUrl ?? null }))}
              selected={genre === name}
              onSelect={() => setGenre(name)}
            />
          ))}
        </div>
        <div className="grid max-w-md grid-cols-4 gap-2">
          {["2015", "2014", "2013", "2012"].map((y, i) => (
            <YearTile key={y} year={y} count={20 - i * 3} selected={year === y} onSelect={() => setYear(y)} />
          ))}
        </div>
      </div>
    );
  },
};

export const RandomPicker: StoryObj = {
  render: function Render() {
    const [run, setRun] = useState(() => restingReel(sampleGames));
    const [picked, setPicked] = useState(false);
    const result = picked ? run.covers[run.end]! : null;
    return (
      <RandomPick
        className="max-w-md"
        run={run}
        count={sampleGames.length}
        result={result && { ...result, meta: "Backlog · PC · ~25h to beat", note: "Added Mar 4, 2024" }}
        onSpin={() => {
          setPicked(false);
          setRun(spinReel(sampleGames, sampleGames[Math.floor(Math.random() * sampleGames.length)]!, run));
        }}
        onLanded={() => {
          setRun(landedReel(run));
          setPicked(true);
        }}
        onOpen={() => {}}
        actions={
          <Button size="sm" variant="primary" icon="play">
            Play it
          </Button>
        }
      />
    );
  },
};

export const StatHeadline: StoryObj = {
  render: () => (
    <div className="flex max-w-3xl flex-col gap-5">
      <StatHero
        label="Played in 2026"
        value="124h"
        meta="38 sessions · 29 days · 7 games"
        game={sampleGames[0]}
        gameLabel="Most played · 41h"
        onOpenGame={() => {}}
      />
      <StatHero label="Played in 2025" value="3 sessions" meta="2 days · 1 game" />
    </div>
  ),
};

/** Drawn, so the story needs no files. */
const shot = (hue: number) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9" fill="hsl(${hue} 60% 45%)"/><circle cx="12" cy="2.5" r="1.2" fill="hsl(${hue} 80% 80%)"/><path d="M0 9 5 4l4 3 3-2 4 4z" fill="hsl(${hue} 60% 22%)"/></svg>`)}`;

export const Screenshots: StoryObj = {
  render: () => <ScreenshotRow title="Hades" shots={[200, 280, 20, 120, 330].map((hue) => ({ url: shot(hue), fullUrl: shot(hue) }))} />,
};
