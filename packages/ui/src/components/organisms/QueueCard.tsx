import type { ReactNode, Ref } from "react";
import { cn } from "../../lib/utils";
import type { GameSummary } from "../../types/game";
import { Art } from "../atoms/Art";
import { Button } from "../atoms/Button";
import { Icon } from "../atoms/Icon";
import { IconButton } from "../atoms/IconButton";
import { NumberBadge } from "../atoms/NumberBadge";

export interface QueueCardProps {
  game: GameSummary;
  /** 1-based position in Up next. */
  position: number;
  total: number;
  onMove: (game: GameSummary, direction: "up" | "down") => void;
  /** Shown on the first card only: the next game to play. */
  onStart?: (game: GameSummary) => void;
  onOpen?: (game: GameSummary) => void;
  onRemove?: (game: GameSummary) => void;
  /** Start and Remove do nothing for now, e.g. while one is running. */
  busy?: boolean;
  /** Second line, e.g. time to beat. Defaults to platform · ownership. */
  meta?: ReactNode;
  /**
   * Pass to show a drag grip and make the card draggable (pointer and touch).
   * The caller wires up dragging; the buttons sit in `data-drag-ignore` areas
   * that should never start a drag. The arrows stay the keyboard and screen
   * reader way to reorder, so the grip is not focusable.
   */
  handleRef?: Ref<HTMLSpanElement>;
  /** Being dragged: lifts the card. */
  dragging?: boolean;
  className?: string;
}

/** One row of the Up next screen. Reorder by dragging the card, or with the arrows. */
export function QueueCard({ game, position, total, onMove, onStart, onOpen, onRemove, busy, meta, handleRef, dragging, className }: QueueCardProps) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-xl bg-surface p-3",
        // No iOS long-press callout on the cover: a long press starts the drag.
        handleRef && "cursor-grab select-none [-webkit-touch-callout:none] active:cursor-grabbing",
        dragging && "shadow-float ring-2 ring-accent",
        className,
      )}
    >
      {handleRef && (
        <span ref={handleRef} aria-hidden tabIndex={-1} className="-mr-1 flex h-touch w-6 touch-none items-center justify-center text-muted">
          <Icon name="drag" size={20} />
        </span>
      )}
      <NumberBadge size="lg" value={position} className="w-8 text-center" />
      <Art src={game.coverUrl} title={game.title} seed={game.artSeed} shape="cover" width={52} className="shrink-0 rounded-sm" />
      {/* Title and actions stack so long titles keep their room on a phone. */}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <button type="button" onClick={() => onOpen?.(game)} disabled={!onOpen} className="min-h-touch min-w-0 text-left">
          <span className="block truncate font-display text-[18px] font-extrabold uppercase leading-tight">{game.title}</span>
          <span className="block truncate text-small text-muted">{meta ?? [game.platform, game.ownership].filter(Boolean).join(" · ")}</span>
        </button>
        {((position === 1 && onStart) || onRemove) && (
          <div data-drag-ignore className="flex flex-wrap items-center gap-2">
            {position === 1 && onStart && (
              <Button size="sm" variant="primary" icon="play" disabled={busy} onClick={() => onStart(game)}>
                Start
              </Button>
            )}
            {onRemove && <IconButton icon="close" label={`Remove ${game.title} from Up next`} compact disabled={busy} onClick={() => onRemove(game)} />}
          </div>
        )}
      </div>
      <div data-drag-ignore className="flex flex-col">
        <IconButton
          icon="arrow-up"
          label={`Move ${game.title} up`}
          className="size-touch bg-transparent"
          disabled={position <= 1}
          onClick={() => onMove(game, "up")}
        />
        <IconButton
          icon="arrow-down"
          label={`Move ${game.title} down`}
          className="size-touch bg-transparent"
          disabled={position >= total}
          onClick={() => onMove(game, "down")}
        />
      </div>
    </div>
  );
}
