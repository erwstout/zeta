import type { DiscoverBrowse, Released, ReleasedRange } from "@zeta/shared";
import { Chip, cn, FilterPill, GenreTile, Sheet, YearTile } from "@zeta/ui";
import { useState } from "react";
import { type DiscoverSearch, genreLabel, rangeLabels, releasedLabel } from "../lib/discoverFilter.ts";

export interface DiscoverFiltersProps {
  filter: DiscoverSearch;
  /** Counts for each choice. Null while the first answer loads. */
  browse: DiscoverBrowse | null;
  onChange: (next: DiscoverSearch) => void;
}

const isYear = (r: Released | undefined): r is `${number}` => r != null && !(r in rangeLabels);

/** Quick chips before the first browse answers. */
const defaultRanges: ReleasedRange[] = ["past-year", "past-2-years", "past-5-years"];

/**
 * Discover's filter bar: a Released pill and a Genre pill (each opens its
 * picker), and quick chips for the release ranges.
 */
export function DiscoverFilters({ filter, browse, onChange }: DiscoverFiltersProps) {
  const [open, setOpen] = useState<"released" | "genre" | null>(null);
  const count = (r: ReleasedRange) => browse?.ranges.find((x) => x.value === r)?.count;
  const ranges = browse ? browse.ranges.map((r) => r.value) : defaultRanges;
  const setReleased = (released: Released | undefined) => onChange({ ...filter, released });
  const setGenre = (genre: string | undefined) => onChange({ ...filter, genre });
  const any = filter.released != null || filter.genre != null;

  return (
    // Sticky, so the pills and Clear all stay in reach down long results. With no filter on, a short
    // screen has no room to spare for it.
    <section
      aria-label="Filters"
      className={cn(
        "top-0 z-20 -mx-5 flex flex-col gap-3 border-b border-line bg-bg/95 px-5 py-3 backdrop-blur-sm md:-mx-10 md:px-10",
        any ? "sticky" : "tall:sticky",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <FilterPill
          label="Released"
          icon="calendar"
          placeholder="Any time"
          value={filter.released ? releasedLabel(filter.released) : null}
          onOpen={() => setOpen("released")}
          onClear={() => setReleased(undefined)}
        />
        <FilterPill
          label="Genre"
          icon="tag"
          placeholder="Any genre"
          value={filter.genre ? genreLabel(filter.genre) : null}
          onOpen={() => setOpen("genre")}
          onClear={() => setGenre(undefined)}
        />
        {any && (
          <button
            type="button"
            onClick={() => onChange({})}
            className="min-h-touch px-2 text-small font-semibold text-muted underline underline-offset-4 hover:text-fg"
          >
            Clear all
          </button>
        )}
      </div>
      <div role="group" aria-label="Released" className="-mx-5 -my-[6px] flex gap-2 overflow-x-auto px-5 py-[6px] md:mx-0 md:flex-wrap md:px-0">
        <Chip selected={filter.released == null} count={browse?.anyTime} onClick={() => setReleased(undefined)}>
          Any time
        </Chip>
        {ranges.map((r) => (
          <Chip key={r} selected={filter.released === r} count={count(r)} onClick={() => setReleased(r)}>
            {rangeLabels[r]}
          </Chip>
        ))}
        <Chip icon="calendar" selected={isYear(filter.released)} onClick={() => setOpen("released")}>
          {isYear(filter.released) ? filter.released : "Pick a year…"}
        </Chip>
      </div>

      <ReleasedSheet
        open={open === "released"}
        onOpenChange={(o) => setOpen(o ? "released" : null)}
        browse={browse}
        value={filter.released}
        onPick={(r) => {
          setReleased(r);
          setOpen(null);
        }}
      />
      <GenreSheet
        open={open === "genre"}
        onOpenChange={(o) => setOpen(o ? "genre" : null)}
        browse={browse}
        value={filter.genre}
        released={filter.released}
        onPick={(g) => {
          setGenre(g);
          setOpen(null);
        }}
      />
    </section>
  );
}

interface PickerProps<V> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  browse: DiscoverBrowse | null;
  value: V | undefined;
  onPick: (value: V | undefined) => void;
}

/** Release ranges, then years grouped by decade (only years with picks). */
function ReleasedSheet({ open, onOpenChange, browse, value, onPick }: PickerProps<Released>) {
  const decades = new Map<number, { value: `${number}`; count: number }[]>();
  for (const y of browse?.years ?? []) {
    const d = Math.floor(Number(y.value) / 10) * 10;
    decades.set(d, [...(decades.get(d) ?? []), y]);
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Released" description={browse?.genre ? `Counts are for ${genreLabel(browse.genre)}.` : undefined}>
      <div className="flex flex-col gap-6 pb-3">
        <div className="flex flex-wrap gap-2">
          <Chip selected={value == null} count={browse?.anyTime} onClick={() => onPick(undefined)}>
            Any time
          </Chip>
          {(browse?.ranges ?? []).map((r) => (
            <Chip key={r.value} selected={value === r.value} count={r.count} onClick={() => onPick(r.value)}>
              {rangeLabels[r.value]}
            </Chip>
          ))}
        </div>
        {[...decades].map(([decade, years]) => (
          <section key={decade} aria-label={`${decade}s`} className="flex flex-col gap-2.5">
            <h3 className="text-label font-bold uppercase text-muted">{decade}s</h3>
            <div className="grid grid-cols-4 gap-2">
              {years.map((y) => (
                <YearTile key={y.value} year={y.value} count={y.count} selected={value === y.value} onSelect={() => onPick(y.value)} />
              ))}
            </div>
          </section>
        ))}
        {browse && decades.size === 0 && <p className="text-muted">No years to pick from yet. Picks fill in after Discover refreshes.</p>}
      </div>
    </Sheet>
  );
}

/** Genres with picks under the chosen release filter, as cover tiles. */
function GenreSheet({ open, onOpenChange, browse, value, released, onPick }: PickerProps<string> & { released: Released | undefined }) {
  const genres = browse?.genres ?? [];
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Genre"
      description={released ? `${releasedLabel(released)} · counts are for this time.` : undefined}
      className="md:max-w-2xl"
    >
      <div className="flex flex-col gap-3 pb-3">
        <Chip selected={value == null} onClick={() => onPick(undefined)} className="min-h-touch w-full justify-center">
          Any genre
        </Chip>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {genres.map((g) => (
            <GenreTile
              key={g.value}
              name={genreLabel(g.value)}
              count={g.count}
              covers={g.covers}
              selected={value === g.value}
              onSelect={() => onPick(g.value)}
            />
          ))}
        </div>
        {browse && !genres.length && <p className="text-muted">No genres to pick from{released ? " for this time" : ""} yet.</p>}
      </div>
    </Sheet>
  );
}
