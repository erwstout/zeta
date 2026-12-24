import type { DiscoverBrowse, Released } from "@zeta/shared";
import { useRouter } from "@tanstack/react-router";
import { Chip, cn, GenreTile, Icon, Sheet, TabRow, TabRowButton, YearTile } from "@zeta/ui";
import { useEffect, useState } from "react";
import { type DiscoverSearch, genreLabel, rangeLabels, releasedLabel } from "../lib/discoverFilter.ts";

export interface DiscoverFiltersProps {
  filter: DiscoverSearch;
  /** Counts for each choice under the filters that are on. Null while the first answer loads. */
  browse: DiscoverBrowse | null;
  /** Every genre with picks, whatever the filters. */
  genres: string[];
  onChange: (next: DiscoverSearch) => void;
}

/** Discover's filters on one line: a tab per genre, and the release date at the end. */
export function DiscoverFilters({ filter, browse, genres, onChange }: DiscoverFiltersProps) {
  const [open, setOpen] = useState<"released" | "genre" | null>(null);
  // The router puts the row back where it was scrolled, after the new tab is drawn. This runs after that.
  const router = useRouter();
  const [rendered, setRendered] = useState(0);
  useEffect(() => router.subscribe("onRendered", () => setRendered((n) => n + 1)), [router]);
  const setReleased = (released: Released | undefined) => onChange({ ...filter, released });
  const setGenre = (genre: string | undefined) => onChange({ ...filter, genre });
  const any = filter.released != null || filter.genre != null;
  const withPicks = browse && new Set(browse.genres.map((g) => g.value));
  // A genre from a link may have no picks: its tab still shows, so it's clear what is on.
  const tabs = filter.genre && !genres.includes(filter.genre) ? [filter.genre, ...genres] : genres;

  return (
    // Sticky, so the filters stay in reach down long results. With no filter on, a short
    // screen has no room to spare for it.
    <section
      aria-label="Filters"
      className={cn(
        "top-0 z-20 -mx-5 flex items-center gap-2 border-b border-line bg-bg/95 pr-5 backdrop-blur-sm md:-mx-10 md:pr-10",
        any ? "sticky" : "tall:sticky",
      )}
    >
      <TabRow
        aria-label="Genre"
        className="flex-1 pl-5 md:pl-10"
        options={[
          { value: null, label: filter.released ? "All" : "For you" },
          ...tabs.map((g) => ({ value: g, label: genreLabel(g), empty: withPicks && !withPicks.has(g) ? "no picks" : undefined })),
        ]}
        value={filter.genre ?? null}
        placeKey={rendered}
        onChange={(g) => setGenre(g ?? undefined)}
        end={
          tabs.length > 0 && (
            <TabRowButton onClick={() => setOpen("genre")} className="md:hidden">
              <Icon name="grid" size={16} />
              All genres
            </TabRowButton>
          )
        }
      />
      {/* A mouse can't swipe to the end of the tabs, so on wide screens this stays in view. */}
      {tabs.length > 0 && (
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setOpen("genre")}
          className={cn(pill, "hidden bg-fg/10 text-fg hover:bg-fg/16 md:inline-flex")}
        >
          <Icon name="grid" size={15} />
          All genres
        </button>
      )}
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`Released: ${filter.released ? releasedLabel(filter.released) : "Any time"}`}
        onClick={() => setOpen("released")}
        className={cn(pill, "inline-flex", filter.released ? "bg-accent text-on-accent hover:bg-accent/90" : "bg-fg/10 text-fg hover:bg-fg/16")}
      >
        {filter.released ? releasedLabel(filter.released) : "Any time"}
        <Icon name="chevron-down" size={15} />
      </button>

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

const pill = "my-1.5 min-h-touch shrink-0 items-center gap-1.5 rounded-full px-3.5 text-small font-bold transition-colors";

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
