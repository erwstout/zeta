import { cn } from "../../lib/utils";
import type { GameSummary } from "../../types/game";
import { Button } from "../atoms/Button";
import { GameCover } from "../molecules/GameCover";
import { GameRow } from "../molecules/GameRow";

export interface LibraryGridProps {
  games: GameSummary[];
  view?: "grid" | "list";
  /** Bulk-select mode: pass the selected ids. */
  selecting?: boolean;
  selectedIds?: ReadonlySet<string>;
  onToggleSelect?: (game: GameSummary) => void;
  onOpen?: (game: GameSummary) => void;
  emptyText?: string;
  className?: string;
}

/** Covers in a 3-column grid (more on wider screens), or a list. */
export function LibraryGrid({
  games,
  view = "grid",
  selecting,
  selectedIds,
  onToggleSelect,
  onOpen,
  emptyText = "No games match.",
  className,
}: LibraryGridProps) {
  if (!games.length) return <p className={cn("py-10 text-center text-muted", className)}>{emptyText}</p>;
  const press = selecting ? onToggleSelect : onOpen;
  if (view === "list")
    return (
      <ul className={cn("flex flex-col divide-y divide-line", className)}>
        {games.map((g) => (
          <li key={g.id}>
            <GameRow
              game={g}
              variant="status"
              onPress={press}
              pressed={selecting ? !!selectedIds?.has(g.id) : undefined}
              className={cn(selecting && selectedIds?.has(g.id) && "bg-accent/8")}
            />
          </li>
        ))}
      </ul>
    );
  return (
    <ul className={cn("grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 lg:grid-cols-6", className)}>
      {games.map((g) => (
        <li key={g.id} className="min-w-0">
          <GameCover game={g} badge="status" selected={selecting ? !!selectedIds?.has(g.id) : undefined} onPress={press} />
        </li>
      ))}
    </ul>
  );
}

export interface BulkBarProps {
  count: number;
  onChangeStatus: () => void;
  onAddToUpNext?: () => void;
  onDelete?: () => void;
  onCancel: () => void;
  className?: string;
}

/** Appears when selecting in the library. */
export function BulkBar({ count, onChangeStatus, onAddToUpNext, onDelete, onCancel, className }: BulkBarProps) {
  return (
    <div
      role="toolbar"
      aria-label="Selected games"
      className={cn(
        "fixed inset-x-3 bottom-[max(--spacing(3),env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-xl items-center gap-2 rounded-2xl bg-raised p-2 pl-4 shadow-float animate-sheet-up",
        className,
      )}
    >
      <span className="flex-1 font-semibold" aria-live="polite">
        {count} selected
      </span>
      <Button size="sm" variant="primary" onClick={onChangeStatus} disabled={!count}>
        Status
      </Button>
      {onAddToUpNext && (
        <Button size="sm" icon="queue" onClick={onAddToUpNext} disabled={!count}>
          Up next
        </Button>
      )}
      {onDelete && <Button size="sm" icon="trash" onClick={onDelete} disabled={!count} aria-label="Delete" />}
      <Button size="sm" onClick={onCancel}>
        Done
      </Button>
    </div>
  );
}
