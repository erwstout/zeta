import { cn } from "../../lib/utils";
import type { GameSummary } from "../../types/game";
import { Art } from "../atoms/Art";
import { Button } from "../atoms/Button";
import { IconButton } from "../atoms/IconButton";
import { NumberBadge } from "../atoms/NumberBadge";

export interface QueueCardProps {
  game: GameSummary;
  /** 1-based position in Up next. */
  position: number;
  total: number;
  onMove: (game: GameSummary, direction: "up" | "down") => void;
  onStart?: (game: GameSummary) => void;
  onOpen?: (game: GameSummary) => void;
  className?: string;
}

/** One row of the Up next screen. Reorder with arrows (drag can be layered on later). */
export function QueueCard({ game, position, total, onMove, onStart, onOpen, className }: QueueCardProps) {
  return (
    <div className={cn("flex items-center gap-3 rounded-xl bg-surface p-3", className)}>
      <NumberBadge size="lg" value={position} className="w-8 text-center" />
      <button type="button" onClick={() => onOpen?.(game)} disabled={!onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <Art src={game.coverUrl} title={game.title} shape="cover" width={52} className="rounded-sm" />
        <span className="min-w-0">
          <span className="block truncate font-display text-[18px] font-extrabold uppercase leading-tight">{game.title}</span>
          <span className="block truncate text-small text-muted">{[game.platform, game.ownership].filter(Boolean).join(" · ")}</span>
        </span>
      </button>
      {position === 1 && onStart && (
        <Button size="sm" variant="primary" onClick={() => onStart(game)}>Start</Button>
      )}
      <div className="flex flex-col">
        <IconButton icon="arrow-up" label={`Move ${game.title} up`} className="size-11 bg-transparent" disabled={position <= 1} onClick={() => onMove(game, "up")} />
        <IconButton icon="arrow-down" label={`Move ${game.title} down`} className="size-11 bg-transparent" disabled={position >= total} onClick={() => onMove(game, "down")} />
      </div>
    </div>
  );
}
