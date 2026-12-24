import { cn } from "../../lib/utils";
import { Art } from "../atoms/Art";

export interface GenreTileProps {
  /** Shown name, e.g. "Role-playing". */
  name: string;
  /** Picks in this genre. */
  count: number;
  /** Up to three covers of top picks in the genre, drawn behind the name. */
  covers: { title: string; url: string | null }[];
  selected?: boolean;
  onSelect: () => void;
  className?: string;
}

/** A genre to filter by: a strip of its top covers behind the name. */
export function GenreTile({ name, count, covers, selected, onSelect, className }: GenreTileProps) {
  const shown = covers.slice(0, 3);
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`${name}, ${count} pick${count === 1 ? "" : "s"}`}
      onClick={onSelect}
      className={cn(
        "group relative isolate h-26 overflow-hidden rounded-xl bg-raised text-left outline-offset-2 transition-transform active:scale-[0.98]",
        // Drawn over the covers: a ring on the button itself would sit behind them.
        selected && "after:absolute after:inset-0 after:rounded-xl after:border-3 after:border-accent after:content-['']",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn("absolute inset-0 -z-20 grid gap-0.5", shown.length >= 3 ? "grid-cols-3" : shown.length === 2 ? "grid-cols-2" : "grid-cols-1")}
      >
        {shown.map((c) => (
          // Title and URL together: two covers can share a title (remakes).
          <Art
            key={`${c.title}|${c.url}`}
            src={c.url}
            title={c.title}
            shape="hero"
            className="size-full transition-transform duration-300 group-hover:scale-105"
          />
        ))}
      </span>
      <span aria-hidden className="absolute inset-0 -z-10 bg-linear-to-t from-shade/90 via-shade/45 to-shade/10" />
      <span className="absolute inset-x-3 bottom-2.5 flex items-baseline justify-between gap-2 text-on-art">
        <span className="truncate text-body font-bold">{name}</span>
        <span className="text-small tabular-nums text-on-art/75">{count}</span>
      </span>
    </button>
  );
}

export interface YearTileProps {
  year: string;
  count: number;
  selected?: boolean;
  onSelect: () => void;
  className?: string;
}

/** One year to filter by, with its pick count. */
export function YearTile({ year, count, selected, onSelect, className }: YearTileProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`${year}, ${count} pick${count === 1 ? "" : "s"}`}
      onClick={onSelect}
      className={cn(
        "flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-lg transition-colors",
        selected ? "bg-accent text-on-accent" : "bg-fg/7 text-fg hover:bg-fg/12",
        className,
      )}
    >
      <span className="text-body font-bold tabular-nums">{year}</span>
      <span className={cn("text-label tracking-normal tabular-nums", selected ? "opacity-70" : "text-muted")}>{count}</span>
    </button>
  );
}
