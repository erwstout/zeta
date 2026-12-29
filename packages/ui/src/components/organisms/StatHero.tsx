import type { ReactNode } from "react";
import { cn } from "../../lib/utils";
import type { GameSummary } from "../../types/game";
import { Art } from "../atoms/Art";
import { Icon } from "../atoms/Icon";

export interface StatHeroProps {
  /** e.g. "Played in 2026". */
  label: string;
  /** The one big number. */
  value: string;
  /** Supporting numbers under it. */
  meta?: ReactNode;
  /** The game behind the number: its art fills the back. */
  game?: GameSummary;
  /** Names the game's part, e.g. "Most played · 41h". */
  gameLabel?: string;
  onOpenGame?: (game: GameSummary) => void;
  className?: string;
}

/** The headline of the Stats page: one number over the art of the game behind it. */
export function StatHero({ label, value, meta, game, gameLabel, onOpenGame, className }: StatHeroProps) {
  return (
    <section
      aria-label={label}
      className={cn(
        "relative isolate flex min-h-80 flex-col justify-end gap-6 overflow-hidden rounded-2xl p-5 md:min-h-96 md:flex-row md:items-end md:justify-between md:p-8",
        game ? "bg-raised text-on-art" : "bg-surface text-fg",
        className,
      )}
    >
      {game && (
        <>
          <Art
            src={game.heroUrl ?? game.coverUrl}
            title={game.title}
            seed={game.artSeed}
            shape="hero"
            priority
            // A cover is too small to fill a wide hero sharply.
            className={cn("absolute inset-0 -z-10 size-full", !game.heroUrl && game.coverUrl && "scale-125 blur-2xl")}
          />
          <div aria-hidden className="scrim-hero absolute inset-0 -z-10" />
          <div aria-hidden className="absolute inset-0 -z-10 bg-linear-to-t from-shade/70 to-transparent" />
        </>
      )}
      <div className="min-w-0">
        <h2 className={cn("text-label font-bold uppercase", game ? "text-on-art/80" : "text-muted")}>{label}</h2>
        <p
          className={cn(
            "mt-2 font-display text-[64px] font-extrabold leading-[0.9] tracking-[-0.03em] tabular-nums md:text-[96px]",
            game ? "text-on-art-accent" : "text-accent",
          )}
        >
          {value}
        </p>
        {meta && <p className={cn("mt-3 font-semibold", game ? "text-on-art/90" : "text-muted")}>{meta}</p>}
      </div>
      {game && (
        <button type="button" onClick={() => onOpenGame?.(game)} className="flex min-h-touch min-w-0 items-center gap-3 rounded-lg text-left md:max-w-xs">
          <span className="min-w-0">
            <span className="block text-small text-on-art/80">{gameLabel}</span>
            <span className="block truncate font-semibold">{game.title}</span>
          </span>
          <Icon name="chevron-right" size={18} />
        </button>
      )}
    </section>
  );
}
