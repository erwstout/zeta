import { useState, type ReactNode } from "react";
import { formatMinutes } from "../../lib/format";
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
  className?: string;
}

/** The heart of Home. Big art, big title, one big action. */
export function NowPlayingHero({
  games, index: controlled, onIndexChange, onLog, onOpen, onOpenUpNext, progressFor, metaFor, topRight, className,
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
      {game && <Art src={game.heroUrl ?? game.coverUrl} title={game.title} shape="hero" className="absolute inset-0 -z-10 size-full" />}
      <div className="scrim-hero absolute inset-0 -z-10" />
      <div className="flex items-center justify-between gap-3 px-5 pt-5">
        <Wordmark className="text-on-art" />
        <div className="flex items-center gap-2">
          {count > 1 && <span className="text-small font-semibold text-on-art/80">{index + 1} of {count} playing</span>}
          {topRight}
        </div>
      </div>

      {game ? (
        <div className="mt-auto flex flex-col gap-3 px-5 pb-[calc(--spacing(6)+var(--spacing-sheet-overlap))] text-on-art">
          <div className="text-label font-bold uppercase text-on-art/80">Now playing</div>
          <button type="button" onClick={() => onOpen?.(game)} disabled={!onOpen} className="text-left">
            <h2 className="font-display text-display-xl font-extrabold uppercase">{game.title}</h2>
          </button>
          <div className="text-small text-on-art/80">{metaFor?.(game) ?? [game.platform, game.ownership].filter(Boolean).join(" · ")}</div>
          {game.minutesPlayed !== undefined && (
            <div className="font-semibold">{formatMinutes(game.minutesPlayed)} played</div>
          )}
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
        <div className="mt-auto flex flex-col items-start gap-3 px-5 pb-[calc(--spacing(6)+var(--spacing-sheet-overlap))]">
          <StatusPill status="playing">Nothing playing</StatusPill>
          <h2 className="font-display text-display-l font-extrabold">Pick your next game</h2>
          <p className="text-muted">Start something from your Up next queue.</p>
          {onOpenUpNext && <Button variant="primary" icon="queue" onClick={onOpenUpNext}>Open Up next</Button>}
        </div>
      )}
    </section>
  );
}

export interface GameHeroProps {
  game: GameSummary;
  onBack?: () => void;
  actions?: ReactNode;
  className?: string;
}

/** Game page variant: cover + title + genres over the art instead of stats. */
export function GameHero({ game, onBack, actions, className }: GameHeroProps) {
  return (
    <section className={cn("relative isolate flex min-h-[360px] flex-col overflow-hidden bg-raised text-on-art", className)}>
      <Art src={game.heroUrl ?? game.coverUrl} title={game.title} shape="hero" className="absolute inset-0 -z-10 size-full" />
      <div className="scrim-hero absolute inset-0 -z-10" />
      <div className="flex items-center justify-between px-5 pt-5">
        {onBack ? <IconButton variant="overlay" icon="chevron-left" label="Back" onClick={onBack} /> : <span />}
        <div className="flex gap-2">{actions}</div>
      </div>
      <div className="mt-auto flex items-end gap-4 px-5 pb-[calc(--spacing(5)+var(--spacing-sheet-overlap))]">
        <Art src={game.coverUrl} title={game.title} shape="cover" width={92} className="shadow-float" />
        <div className="min-w-0 flex-1">
          <StatusPill status={game.status} onArt className="mb-2" />
          <h1 className="font-display text-display-l font-extrabold uppercase">{game.title}</h1>
          {game.genres?.length ? <div className="mt-1 text-small text-on-art/80">{game.genres.join(" · ")}</div> : null}
        </div>
      </div>
    </section>
  );
}

export interface HeroSheetProps {
  children: ReactNode;
  className?: string;
}

/**
 * The details under a hero, drawn as a sheet: rounded top corners, sliding up over the hero's bottom edge.
 * Put it right after a NowPlayingHero or GameHero; they leave room at the bottom for the overlap.
 */
export function HeroSheet({ children, className }: HeroSheetProps) {
  return (
    <div className={cn("relative z-10 -mt-sheet-overlap rounded-t-2xl bg-bg pt-6", className)}>
      {children}
    </div>
  );
}
