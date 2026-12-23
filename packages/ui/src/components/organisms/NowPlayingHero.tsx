import { type CSSProperties, type ReactNode, useRef, useState } from "react";
import { formatMinutes } from "../../lib/format";
import { useHeroCollapse } from "../../lib/useHeroCollapse";
import { cn } from "../../lib/utils";
import type { GameSummary } from "../../types/game";
import { Art } from "../atoms/Art";
import { Button } from "../atoms/Button";
import { IconButton } from "../atoms/IconButton";
import { ProgressBar } from "../atoms/ProgressBar";
import { StatusPill } from "../atoms/StatusPill";
import { Wordmark } from "../atoms/Wordmark";

export interface NowPlayingHeroProps {
  /** Games with status "playing". */
  games: GameSummary[];
  /** Controlled index; leave out to let the hero manage it. */
  index?: number;
  onIndexChange?: (index: number) => void;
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

/** The heart of Home. Big art, big title, one big action. */
export function NowPlayingHero({
  games,
  index: controlled,
  onIndexChange,
  onLog,
  onOpen,
  onOpenUpNext,
  progressFor,
  metaFor,
  topRight,
  overlap,
  className,
}: NowPlayingHeroProps) {
  const [own, setOwn] = useState(0);
  const count = games.length;
  const index = Math.min(controlled ?? own, Math.max(0, count - 1));
  const go = (i: number) => {
    const next = (i + count) % count;
    setOwn(next);
    onIndexChange?.(next);
  };
  const game = games[index];

  return (
    <section aria-label="Now playing" className={cn("relative isolate flex min-h-[480px] flex-col overflow-hidden bg-raised", className)}>
      {game && (
        <Art src={game.heroUrl ?? game.coverUrl} title={game.title} seed={game.artSeed} shape="hero" priority className="absolute inset-0 -z-10 size-full" />
      )}
      <div className="scrim-hero absolute inset-0 -z-10" />
      <div className="flex items-center justify-between gap-3 px-5 pt-5">
        <Wordmark className="text-on-art" />
        <div className="flex items-center gap-2">
          {count > 1 && (
            <span className="text-small font-semibold text-on-art/80">
              {index + 1} of {count} playing
            </span>
          )}
          {topRight}
        </div>
      </div>

      {game ? (
        <div className={cn("mt-auto flex flex-col gap-3 px-5 pb-6 text-on-art", overlap && "pb-[calc(--spacing(6)+var(--spacing-sheet-overlap))]")}>
          <div className="text-label font-bold uppercase text-on-art/80">Now playing</div>
          <button type="button" onClick={() => onOpen?.(game)} disabled={!onOpen} className="text-left">
            <h2 className="font-display text-display-xl font-extrabold uppercase">{game.title}</h2>
          </button>
          <div className="text-small text-on-art/80">{metaFor?.(game) ?? [game.platform, game.ownership].filter(Boolean).join(" · ")}</div>
          {game.minutesPlayed !== undefined && <div className="font-semibold">{formatMinutes(game.minutesPlayed)} played</div>}
          {progressFor?.(game) !== undefined && <ProgressBar value={progressFor(game)!} label="Progress" className="bg-on-art/20" />}
          <div className="mt-2 flex items-center gap-2">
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
        </div>
      ) : (
        <div className={cn("mt-auto flex flex-col items-start gap-3 px-5 pb-6", overlap && "pb-[calc(--spacing(6)+var(--spacing-sheet-overlap))]")}>
          <StatusPill status="playing">Nothing playing</StatusPill>
          <h2 className="font-display text-display-l font-extrabold">Pick your next game</h2>
          <p className="text-muted">Start something from your Up next queue.</p>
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
  game: GameSummary;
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
export function GameHero({ game, onBack, actions, overlap, collapse = false, className }: GameHeroProps) {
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
          <Art src={game.coverUrl} title={game.title} seed={game.artSeed} shape="cover" width={92} className="shadow-float" />
          <div className="min-w-0 flex-1">
            <StatusPill status={game.status} onArt className="mb-2" />
            <h1 className="font-display text-display-l font-extrabold uppercase">{game.title}</h1>
            {game.genres?.length ? <div className="mt-1 text-small text-on-art/80">{game.genres.join(" · ")}</div> : null}
          </div>
        </div>
      </div>
    </section>
  );
}
