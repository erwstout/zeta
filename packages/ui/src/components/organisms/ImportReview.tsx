import { useId } from "react";
import { cn } from "../../lib/utils";
import { gameStatuses, statusLabels, type GameStatus } from "../../theme/tokens";
import type { GameSummary } from "../../types/game";
import { Art } from "../atoms/Art";
import { Checkbox } from "../atoms/Checkbox";
import { Select } from "../atoms/Select";

export interface ImportItem {
  game: GameSummary;
  include: boolean;
}

export interface ImportReviewProps {
  items: ImportItem[];
  onToggle: (id: string, include: boolean) => void;
  onStatusChange: (id: string, status: GameStatus) => void;
  className?: string;
}

const statusOptions = gameStatuses.map((s) => ({ value: s, label: statusLabels[s] }));

/** Review games found by an import before adding them: include or skip, and set a status. */
export function ImportReview({ items, onToggle, onStatusChange, className }: ImportReviewProps) {
  const included = items.filter((i) => i.include).length;
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="text-label font-bold uppercase text-muted">{included} of {items.length} will be added</div>
      <ul className="flex flex-col divide-y divide-line">
        {items.map((it) => (
          <ImportRow key={it.game.id} item={it} onToggle={onToggle} onStatusChange={onStatusChange} />
        ))}
      </ul>
    </div>
  );
}

function ImportRow({ item, onToggle, onStatusChange }: { item: ImportItem } & Pick<ImportReviewProps, "onToggle" | "onStatusChange">) {
  const id = useId();
  const g = item.game;
  return (
    <li className={cn("flex items-center gap-3 py-2", !item.include && "opacity-50")}>
      <Checkbox id={id} checked={item.include} onCheckedChange={(c) => onToggle(g.id, c === true)} />
      <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
        <Art src={g.coverUrl} title={g.title} shape="square" width={40} />
        <span className="min-w-0">
          <span className="block truncate font-semibold">{g.title}</span>
          {g.platform && <span className="block truncate text-small text-muted">{g.platform}</span>}
        </span>
      </label>
      <Select
        size="sm"
        aria-label={`Status for ${g.title}`}
        value={g.status}
        onValueChange={(v) => onStatusChange(g.id, v as GameStatus)}
        options={statusOptions}
        disabled={!item.include}
      />
    </li>
  );
}
