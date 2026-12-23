import { memo, type ReactNode } from "react";
import { cn } from "../../lib/utils";
import type { GameSummary } from "../../types/game";
import { Art } from "../atoms/Art";
import { Icon } from "../atoms/Icon";
import { NumberBadge } from "../atoms/NumberBadge";
import { StatusPill } from "../atoms/StatusPill";

export interface GameCoverProps {
  game: GameSummary;
  /** What sits on the cover: queue number, status pill, or nothing. */
  badge?: "queue" | "status" | "none";
  /** Bulk-select mode: shows a check ring. */
  selected?: boolean;
  /** Show the title under the cover. Default true. */
  showTitle?: boolean;
  width?: number;
  onPress?: (game: GameSummary) => void;
  /** Extra content under the title. */
  footer?: ReactNode;
  className?: string;
}

/** Memoized: a library can hold a thousand of them. Give it a stable `onPress`. */
export const GameCover = memo(function GameCover({ game, badge = "none", selected, showTitle = true, width, onPress, footer, className }: GameCoverProps) {
  const body = (
    <>
      <span className={cn("relative block rounded-lg", selected && "ring-2 ring-accent ring-offset-2 ring-offset-bg")}>
        <Art src={game.coverUrl} title={game.title} seed={game.artSeed} shape="cover" showTitle={!game.coverUrl && !showTitle} className="w-full" />
        {badge === "queue" && game.queuePosition !== undefined && <NumberBadge value={game.queuePosition} className="absolute left-2 top-2" />}
        {badge === "status" && <StatusPill status={game.status} onArt className="absolute left-2 top-2" />}
        {selected !== undefined && (
          <span
            className={cn(
              "absolute right-2 top-2 flex size-6 items-center justify-center rounded-full border-2",
              selected ? "border-accent bg-accent text-on-accent" : "border-on-art/80 bg-shade/30",
            )}
          >
            {selected && <Icon name="check" size={14} strokeWidth={3} />}
          </span>
        )}
      </span>
      {showTitle && <span className="mt-2 block truncate text-small font-semibold text-fg">{game.title}</span>}
      {footer}
    </>
  );
  // Fill the cell unless a width is given (a button would otherwise shrink to its content).
  const cls = cn("block min-w-0 text-left", width === undefined && "w-full", className);
  if (!onPress)
    return (
      <div className={cls} style={{ width }}>
        {body}
      </div>
    );
  return (
    <button
      type="button"
      onClick={() => onPress(game)}
      aria-label={showTitle ? undefined : game.title}
      aria-pressed={selected}
      className={cn(cls, "rounded-lg transition-transform active:scale-[0.98]")}
      style={{ width }}
    >
      {body}
    </button>
  );
});
