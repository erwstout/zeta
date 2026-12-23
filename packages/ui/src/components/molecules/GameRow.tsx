import { memo, type ReactNode } from "react";
import { formatMinutes } from "../../lib/format";
import { cn } from "../../lib/utils";
import type { GameSummary } from "../../types/game";
import { Art } from "../atoms/Art";
import { StatusPill } from "../atoms/StatusPill";

export interface GameRowProps {
  game: GameSummary;
  /**
   * session: play log entry (shows duration) · picker: add flow (pick a game) · status: library list, search result.
   */
  variant?: "session" | "picker" | "status";
  /** Minutes for a session row. */
  minutes?: number;
  /** Second line, e.g. a date or note. Defaults to platform · ownership. */
  subtitle?: ReactNode;
  /** Right-side content. Defaults by variant. */
  trailing?: ReactNode;
  onPress?: (game: GameSummary) => void;
  /** Selection state in bulk-select mode (exposed as aria-pressed). */
  pressed?: boolean;
  className?: string;
}

/** Memoized, like GameCover. */
export const GameRow = memo(function GameRow({ game, variant = "status", minutes, subtitle, trailing, onPress, pressed, className }: GameRowProps) {
  const sub = subtitle ?? [game.platform, game.ownership].filter(Boolean).join(" · ");
  const right =
    trailing ??
    (variant === "session" && minutes !== undefined ? (
      <span className="font-display text-heading font-extrabold tabular-nums">{formatMinutes(minutes)}</span>
    ) : variant === "status" ? (
      <StatusPill status={game.status} />
    ) : null);
  const content = (
    <>
      <Art src={game.coverUrl} title={game.title} seed={game.artSeed} shape="square" width={46} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-fg">{game.title}</span>
        {sub && <span className="block truncate text-small text-muted">{sub}</span>}
      </span>
      {right}
    </>
  );
  const cls = cn("flex min-h-[62px] w-full items-center gap-3 py-2 text-left", className);
  return onPress ? (
    <button type="button" onClick={() => onPress(game)} aria-pressed={pressed} className={cn(cls, "rounded-lg hover:bg-fg/5")}>
      {content}
    </button>
  ) : (
    <div className={cls}>{content}</div>
  );
});
