import { useQuery } from "@tanstack/react-query";
import type { LibraryEntry } from "@zeta/shared";
import { ScreenshotRow, ScreenshotRowPlaceholder } from "@zeta/ui";
import { screenshotsQuery } from "../lib/api.ts";
import { igdbIdOf } from "../lib/games.ts";
import { useLookupsAvailable } from "../lib/lookups.ts";

/** The game's screenshots from IGDB. Nothing for games IGDB has none of, games added by hand, or while game lookups are off. */
export function Screenshots({ entry }: { entry: LibraryEntry }) {
  const igdbId = igdbIdOf(entry);
  const available = useLookupsAvailable() && !!igdbId;
  const shots = useQuery({ ...screenshotsQuery(igdbId ?? 0), enabled: available });

  // Only when there is nothing to show: a failed reload keeps the row it had.
  if (!available || shots.isLoadingError) return null;
  if (shots.isPending) return <ScreenshotRowPlaceholder />;
  return <ScreenshotRow shots={shots.data} title={entry.game.title} />;
}
