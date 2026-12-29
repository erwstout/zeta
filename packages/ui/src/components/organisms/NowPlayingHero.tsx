import { type CSSProperties, type ReactNode, useRef, useState } from "react";
import { formatMinutes } from "../../lib/format";
import { useHeroCollapse } from "../../lib/useHeroCollapse";
import { useSwipeTrack } from "../../lib/useSwipeTrack";
import { cn } from "../../lib/utils";
import type { GameSummary } from "../../types/game";
import { Art } from "../atoms/Art";
import { Button } from "../atoms/Button";
import { CountUp } from "../atoms/CountUp";
import { IconButton } from "../atoms/IconButton";
import { PageDots, ProgressBar } from "../atoms/ProgressBar";
import { StatusPill } from "../atoms/StatusPill";
import { Wordmark } from "../atoms/Wordmark";

export interface NowPlayingHeroProps {
  /** Games with status "playing", the one playing now first. When another takes its place, the hero goes to it. */
  games: GameSummary[];
  onLog: (game: GameSummary) => void;
  onOpen?: (game: GameSummary) => void;
  /** Empty state action. */
  onOpenUpNext?: () => void;
  /** Optional 0–100 progress per game (e.g. toward an estimate). */
  progressFor?: (game: GameSummary) => number | undefined;
  /** Second line under the title. Default: platform · ownership. */
  metaFor?: (game: GameSummary) => ReactNode;
  /** Right side of the top bar (e.g. a settings IconButton). */
  topRight?: ReactNode;
  /** Leave room at the bottom for a HeroSheet that slides up over the hero. */
  overlap?: boolean;
  className?: string;
}

/** While a slide moves: the art drifts slower than the page, and the text fades ahead of it. See useSwipeTrack. */
const slideStyle = {
  art: { transform: "translateX(calc(var(--slide-p, 0) * 40%))" },
  text: {
    transform: "translateX(calc(var(--slide-p, 0) * -12%))",
    opacity: "calc(1 - max(var(--slide-p, 0), -1 * var(--slide-p, 0)) * 1.6)",
  },
} satisfies Record<string, CSSProperties>;

/** More games than this and the dots would crowd the top bar: words instead. */
const MAX_DOTS = 6;

/** The heart of Home. Big art, big title, one big action. Swipe, or use the arrows, to see the other games. */
export function NowPlayingHero({ games, onLog, onOpen, onOpenUpNext, progressFor, metaFor, topRight, overlap, className }: NowPlayingHeroProps) {
  const first = games[0]?.id;
  /** The game in view, and its place for when it leaves the list. `first` is the first game back then. */
  const [view, setView] = useState({ first, id: first, at: 0 });
  if (first !== view.first) setView({ first, id: first, at: 0 });
  const count = games.length;
  const place = games.findIndex((g) => g.id === view.id);
  const index = place >= 0 ? place : Math.min(view.at, Math.max(0, count - 1));
  const track = useRef<HTMLDivElement>(null);
  const onIndex = (next: number) => setView({ first, id: games[next]?.id, at: next });
  const slides = games.map((g) => g.id).join(" ");
  const glide = useSwipeTrack(track, index, slides, onIndex);
  const go = (i: number) => {
    const next = (i + count) % count;
    onIndex(next);
    glide(next);
  };
  const game = games[index];
  const counter = `${index + 1} of ${count} playing`;

  return (
    <section aria-label="Now playing" className={cn("relative isolate flex min-h-[480px] flex-col overflow-hidden bg-art-ground", className)}>
      {!game && <div className="scrim-hero absolute inset-0 -z-10" />}
      <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-3 px-5 pt-5">
        <Wordmark className="text-on-art" />
        <div className="flex items-center gap-2">
          {count > 1 &&
            (count > MAX_DOTS ? (
              <span className="text-small font-semibold text-on-art/80">{counter}</span>
            ) : (
              <>
                <span className="sr-only">{counter}</span>
                <span aria-hidden>
                  <PageDots count={count} active={index} onArt />
                </span>
              </>
            ))}
          {topRight}
        </div>
      </div>

      {game ? (
        <>
          <div ref={track} className="flex flex-1 snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain text-on-art">
            {games.map((g, i) => (
              <div
                key={g.id}
                // Off screen: not there for the keyboard or a screen reader. A swipe still works, it lands on the track.
                inert={i !== index}
                aria-hidden={i !== index || undefined}
                className="relative isolate flex w-full shrink-0 snap-start snap-always flex-col justify-end overflow-hidden"
              >
                {/* The neighbors load too, so a swipe doesn't uncover an empty slide. */}
                <div className="absolute inset-0 -z-10" style={slideStyle.art}>
                  <Art src={g.heroUrl ?? g.coverUrl} title={g.title} seed={g.artSeed} shape="hero" priority={Math.abs(i - index) <= 1} className="size-full" />
                </div>
                <div className="scrim-hero absolute inset-0 -z-10" />
                {/* The bottom padding is room for the buttons, which stay put. */}
                <div
                  className={cn("flex flex-col gap-3 px-5 pb-23 pt-20", overlap && "pb-[calc(--spacing(23)+var(--spacing-sheet-overlap))]")}
                  style={slideStyle.text}
                >
                  <div className="text-label font-bold uppercase text-on-art/80">Now playing</div>
                  <button type="button" onClick={() => onOpen?.(g)} disabled={!onOpen} className="text-left">
                    <h2 className="font-display text-display-xl font-extrabold uppercase">{g.title}</h2>
                  </button>
                  <div className="text-small text-on-art/80">{metaFor?.(g) ?? [g.platform, g.ownership].filter(Boolean).join(" · ")}</div>
                  {g.minutesPlayed !== undefined && (
                    <div className="font-semibold">
                      <CountUp value={g.minutesPlayed} format={formatMinutes} /> played
                    </div>
                  )}
                  {progressFor?.(g) !== undefined && <ProgressBar value={progressFor(g)!} label="Progress" onArt />}
                </div>
              </div>
            ))}
          </div>
          <div className={cn("absolute inset-x-5 bottom-6 flex items-center gap-2", overlap && "bottom-[calc(--spacing(6)+var(--spacing-sheet-overlap))]")}>
            <Button variant="primary" icon="play" className="flex-1" onClick={() => onLog(game)}>
              Log session
            </Button>
            {count > 1 && (
              <>
                <IconButton variant="overlay" icon="chevron-left" label="Previous game" onClick={() => go(index - 1)} />
                <IconButton variant="overlay" icon="chevron-right" label="Next game" onClick={() => go(index + 1)} />
              </>
            )}
          </div>
        </>
      ) : (
        <div className={cn("mt-auto flex flex-col items-start gap-3 px-5 pb-6 pt-20", overlap && "pb-[calc(--spacing(6)+var(--spacing-sheet-overlap))]")}>
          <StatusPill status="playing" onArt>
            Nothing playing
          </StatusPill>
          <h2 className="font-display text-display-l font-extrabold text-on-art">Pick your next game</h2>
          <p className="text-on-art/80">Start something from your Up next queue.</p>
          {onOpenUpNext && (
            <Button variant="primary" icon="queue" onClick={onOpenUpNext}>
              Open Up next
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

/** Scroll-linked styles for a collapsing GameHero, from the vars useHeroCollapse writes. */
const collapseStyle = {
  /** The art stays put and zooms in a touch. Movement is scaled by --hero-motion: none under reduced motion. */
  art: { transform: "scale(calc(1 + var(--hero-p, 0) * 0.06 * var(--hero-motion, 1)))" },
  /** Dims the art as it collapses, so the bar's title reads over any image. */
  dim: { opacity: "calc(var(--hero-p, 0) * 0.55)" },
  /** The big title rides up with the sheet and fades as it slides under the bar (under reduced motion: fades in place). */
  title: {
    transform: "translateY(calc(var(--hero-d, 0px) * -1 * var(--hero-motion, 1)))",
    opacity: "clamp(0, calc(1 - (var(--hero-p, 0) - 0.3) / 0.45), 1)",
  },
  /** The bar's small cover and title fade in over the last stretch. */
  barTitle: {
    transform: "translateY(calc((1 - clamp(0, (var(--hero-p, 0) - 0.6) / 0.4, 1)) * 8px * var(--hero-motion, 1)))",
    opacity: "clamp(0, (var(--hero-p, 0) - 0.6) / 0.4, 1)",
  },
  /** A hairline under the bar, once the sheet meets it, so text sliding under it doesn't look cut. */
  barEdge: { opacity: "clamp(0, (var(--hero-p, 0) - 0.9) / 0.1, 1)" },
} satisfies Record<string, CSSProperties>;

export interface GameHeroProps {
  /** Without a status for a game that isn't in the library. */
  game: Omit<GameSummary, "status"> & Partial<Pick<GameSummary, "status">>;
  /** Small line over the title, in place of the status. */
  label?: string;
  onBack?: () => void;
  actions?: ReactNode;
  /** Leave room at the bottom for a HeroSheet that slides up over the hero. */
  overlap?: boolean;
  /**
   * Keep the hero in place and let the HeroSheet slide up over it on scroll, until only the top bar is left,
   * with a small cover and the title in it. Needs `overlap`, and the HeroSheet must be the hero's next sibling:
   * it is measured to tell how far the page has scrolled. Square any top corners you give the hero with
   * `--hero-p` (e.g. `rounded-t-[calc(var(--radius-2xl)*(1-var(--hero-p,0)))]`) so the pinned bar sits flush.
   */
  collapse?: boolean;
  className?: string;
}

/** Game page variant: cover + title + genres over the art instead of stats. */
export function GameHero({ game, label, onBack, actions, overlap, collapse = false, className }: GameHeroProps) {
  const hero = useRef<HTMLElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const collapsing = collapse && !!overlap;
  useHeroCollapse(hero, bar, collapsing);

  return (
    <section
      ref={hero}
      className={cn(
        "relative isolate flex min-h-[360px] flex-col overflow-hidden bg-raised text-on-art",
        // Sticky under the sheet while it slides up; once only the bar is left, on top of the sheet (useHeroCollapse cuts it to the bar).
        collapsing && "sticky top-0 data-collapsed:z-20",
        className,
      )}
    >
      <Art
        src={game.heroUrl ?? game.coverUrl}
        title={game.title}
        seed={game.artSeed}
        shape="hero"
        priority
        className="absolute inset-0 -z-10 size-full origin-top"
        style={collapsing ? collapseStyle.art : undefined}
      />
      <div className="scrim-hero absolute inset-0 -z-10" />
      {collapsing && <div aria-hidden className="absolute inset-0 -z-10 bg-shade" style={collapseStyle.dim} />}
      <div ref={bar} className={cn("flex items-center gap-3 px-5 pt-5", collapsing && "relative pb-3")}>
        {onBack ? <IconButton variant="overlay" icon="chevron-left" label="Back" onClick={onBack} /> : <span />}
        {collapsing && (
          // The big title is the heading; this copy is for the eye only.
          <div aria-hidden className="flex min-w-0 flex-1 items-center gap-3" style={collapseStyle.barTitle}>
            <Art src={game.coverUrl} title={game.title} seed={game.artSeed} shape="cover" width={28} className="shrink-0" />
            <span className="truncate font-display text-heading font-extrabold uppercase">{game.title}</span>
          </div>
        )}
        <div className="ml-auto flex gap-2">{actions}</div>
        {collapsing && <div aria-hidden className="absolute inset-x-0 bottom-0 h-px bg-line" style={collapseStyle.barEdge} />}
      </div>
      {/* Fills the space under the bar, so a collapsing title is cut off at the bar's edge. */}
      <div className={cn("flex flex-1 flex-col justify-end", collapsing && "overflow-hidden")}>
        <div
          className={cn("flex items-end gap-4 px-5 pb-5", overlap && "pb-[calc(--spacing(5)+var(--spacing-sheet-overlap))]")}
          style={collapsing ? collapseStyle.title : undefined}
        >
          {/* The cover that the page before hands over (see the web app's pageMotion). */}
          <div data-hero-cover className="shrink-0">
            <Art src={game.coverUrl} title={game.title} seed={game.artSeed} shape="cover" width={92} priority className="shadow-float" />
          </div>
          <div className="min-w-0 flex-1">
            {game.status && <StatusPill status={game.status} onArt className="mb-2" />}
            {label && <div className="mb-1 text-label font-bold uppercase text-on-art/80">{label}</div>}
            <h1 className="font-display text-display-l font-extrabold uppercase break-words">{game.title}</h1>
            {game.genres?.length ? <div className="mt-1 text-small text-on-art/80">{game.genres.join(" · ")}</div> : null}
          </div>
        </div>
      </div>
    </section>
  );
}
