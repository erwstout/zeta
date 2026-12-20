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
import { HeroSheet } from "../components/organisms/HeroSheet";
import { GameHero, NowPlayingHero } from "../components/organisms/NowPlayingHero";
import { QueueCard } from "../components/organisms/QueueCard";
import { SetupStep } from "../components/organisms/SetupStep";
import { Sheet } from "../components/organisms/Sheet";
import { UpNextStrip } from "../components/organisms/UpNextStrip";
import { PickRow } from "../components/organisms/PickRow";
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
        <Sheet open={open} onOpenChange={setOpen} title="Log a session" footer={<Button variant="primary" block onClick={() => setOpen(false)}>Save session</Button>}>
          <div className="flex flex-col gap-4">
            <DurationStepper minutes={mins} onChange={setMins} />
            <TextInput placeholder="e.g. Beat chapter 3" aria-label="Note" />
          </div>
        </Sheet>
      </div>
    );
  },
};

export const NowPlayingEmpty: StoryObj = {
  render: () => <div className="-m-5 max-w-xl"><NowPlayingHero games={[]} onLog={() => {}} onOpenUpNext={() => {}} /></div>,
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
        {items.map((g, i) => <QueueCard key={g.id} game={g} position={i + 1} total={items.length} onMove={(game, d) => move(game.id, d)} onStart={() => {}} />)}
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
          query={q} onQueryChange={setQ} status={status} onStatusChange={setStatus}
          counts={{ all: sampleGames.length }} sort={sort} onSortChange={setSort}
          sortOptions={[{ value: "recent", label: "Recently played" }, { value: "az", label: "A–Z" }]}
          view={view} onViewChange={setView} onSelectMode={() => setSelecting(true)}
        />
        <LibraryGrid
          games={games} view={view} selecting={selecting} selectedIds={sel}
          onToggleSelect={(g) => setSel((s) => { const n = new Set(s); n.has(g.id) ? n.delete(g.id) : n.add(g.id); return n; })}
        />
        {selecting && <BulkBar count={sel.size} onChangeStatus={() => {}} onAddToUpNext={() => {}} onCancel={() => { setSelecting(false); setSel(new Set()); }} />}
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
          step={step} total={2}
          title={step === 0 ? "Welcome to ZETA" : "Review your import"}
          description={step === 0 ? "Your backlog, on your own server." : "Pick what to add and set each status."}
          onNext={() => setStep((s) => Math.min(1, s + 1))} onBack={() => setStep(0)} onSkip={() => {}}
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

const whys = ["About 6 hours to beat", "Because you rated Hades 5 stars", "You like Roguelike and Fantasy", "New from Supergiant Games", "In your backlog since Mar 2024"];

export const DiscoverRows: StoryObj = {
  render: function Render() {
    const [hidden, setHidden] = useState<string[]>([]);
    const picks = sampleGames
      .filter((g) => !hidden.includes(g.id))
      .map((g, i) => ({ id: g.id, title: g.title, coverUrl: g.coverUrl, why: whys[i % whys.length]!, comingSoon: i === 2 }));
    return (
      <div className="flex max-w-3xl flex-col gap-8">
        <PickRow title="From your backlog" picks={picks.slice(0, 4)} actionLabel="Up next" actionIcon="queue" onAction={() => {}} onOpen={() => {}} onHide={(p) => setHidden((h) => [...h, p.id])} />
        <PickRow title="Series and studios" picks={picks} actionLabel="Add" onAction={() => {}} onOpen={() => {}} onHide={(p) => setHidden((h) => [...h, p.id])} busyIds={new Set([picks[0]?.id ?? ""])} />
      </div>
    );
  },
};
