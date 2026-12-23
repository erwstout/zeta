import { useQuery } from "@tanstack/react-query";
import type { GameSearchResult } from "@zeta/shared";
import { Button, GameRow, SearchField } from "@zeta/ui";
import { useEffect, useState } from "react";
import { searchQuery } from "../../lib/api.ts";
import { igdbArtSeed } from "../../lib/games.ts";
import { useOpenGame } from "../../lib/nav.ts";
import { PartFailed } from "../QueryView.tsx";

function useDebounced<T>(value: T, ms = 300) {
  const [out, setOut] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setOut(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return out;
}

export interface SearchStepProps {
  q: string;
  onQueryChange: (q: string) => void;
  onPick: (hit: GameSearchResult) => void;
  onManual: () => void;
  onClose: () => void;
}

/** Find the game on IGDB. One already in the library opens instead. */
export function SearchStep({ q, onQueryChange, onPick, onManual, onClose }: SearchStepProps) {
  const query = useDebounced(q.trim());
  const search = useQuery(searchQuery(query));
  const openGame = useOpenGame();

  return (
    <div className="flex flex-col gap-4">
      <SearchField value={q} onChange={onQueryChange} placeholder="Search IGDB" autoFocus />
      {search.isLoadingError ? (
        <PartFailed title="Search failed" query={search} />
      ) : query.length < 2 ? (
        <p className="text-small text-muted">Type at least two letters.</p>
      ) : search.isPending ? (
        <p className="text-small text-muted" aria-live="polite">
          Searching…
        </p>
      ) : search.data.length === 0 ? (
        <p className="text-small text-muted" aria-live="polite">
          No games found.
        </p>
      ) : (
        <ul aria-label="Search results" className="flex flex-col divide-y divide-line">
          {search.data.map((hit) => (
            <li key={hit.igdbId}>
              <GameRow
                variant="picker"
                game={{ id: String(hit.igdbId), title: hit.title, status: "backlog", coverUrl: hit.coverUrl, artSeed: igdbArtSeed(hit.igdbId) }}
                subtitle={[hit.releaseYear, hit.platforms.slice(0, 4).join(", ")].filter(Boolean).join(" · ")}
                trailing={hit.inLibrary ? <span className="text-small font-semibold text-muted">In library</span> : undefined}
                onPress={() => {
                  if (hit.inLibrary) {
                    onClose();
                    openGame(hit.inLibrary);
                  } else onPick(hit);
                }}
              />
            </li>
          ))}
        </ul>
      )}
      <Button variant="dashed" icon="edit" onClick={onManual}>
        Can't find it? Add by hand
      </Button>
    </div>
  );
}
