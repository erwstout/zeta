import { cn } from "../../lib/utils";
import { gameStatuses, statusLabels, type GameStatus } from "../../theme/tokens";
import { IconButton } from "../atoms/IconButton";
import { Select, type SelectOption } from "../atoms/Select";
import { ChipGroup } from "../molecules/ChipGroup";
import { ScreenHeader } from "../molecules/MetaGrid";
import { SearchField } from "../molecules/SearchField";

export type StatusFilter = GameStatus | "all";
export type LibraryView = "grid" | "list";

/** `S` is the sort keys. */
export interface LibraryToolbarProps<S extends string = string> {
  query: string;
  onQueryChange: (q: string) => void;
  status: StatusFilter;
  onStatusChange: (s: StatusFilter) => void;
  /** Game counts per status, for the chips. */
  counts?: Partial<Record<StatusFilter, number>>;
  sort: S;
  sortOptions: readonly SelectOption<S>[];
  onSortChange: (s: S) => void;
  platform?: string;
  platformOptions?: readonly SelectOption[];
  onPlatformChange?: (p: string) => void;
  view: LibraryView;
  onViewChange: (v: LibraryView) => void;
  onSelectMode?: () => void;
  /** Selecting games now. */
  selecting?: boolean;
  className?: string;
}

const statusFilters: StatusFilter[] = ["all", ...gameStatuses];

/** ScreenHeader + SearchField + status ChipGroup + Selects. Sits above LibraryGrid. */
export function LibraryToolbar<S extends string = string>(p: LibraryToolbarProps<S>) {
  const chips = statusFilters.map((s) => ({
    value: s,
    label: s === "all" ? "All" : statusLabels[s],
    count: p.counts?.[s],
  }));
  return (
    <div className={cn("flex flex-col gap-4", p.className)}>
      <ScreenHeader
        title="Library"
        actions={
          <>
            {p.onSelectMode && (
              <IconButton
                icon="check"
                label="Select games"
                aria-pressed={!!p.selecting}
                onClick={p.onSelectMode}
                className={cn(p.selecting && "bg-fg text-bg hover:bg-fg/90")}
              />
            )}
            <IconButton
              icon={p.view === "grid" ? "list" : "grid"}
              label={p.view === "grid" ? "Show as list" : "Show as grid"}
              onClick={() => p.onViewChange(p.view === "grid" ? "list" : "grid")}
            />
          </>
        }
      />
      <SearchField value={p.query} onChange={p.onQueryChange} />
      <ChipGroup aria-label="Filter by status" options={chips} value={p.status} onChange={p.onStatusChange} />
      <div className="flex flex-wrap gap-2">
        <Select size="sm" aria-label="Sort" value={p.sort} onValueChange={p.onSortChange} options={p.sortOptions} />
        {p.platformOptions && p.onPlatformChange && (
          <Select size="sm" aria-label="Platform" value={p.platform} onValueChange={p.onPlatformChange} options={p.platformOptions} placeholder="Platform" />
        )}
      </div>
    </div>
  );
}
