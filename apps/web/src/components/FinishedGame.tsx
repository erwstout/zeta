import { useQuery } from "@tanstack/react-query";
import { FinishMoment, type FinishStat, formatMinutes } from "@zeta/ui";
import { libraryQuery } from "../lib/api.ts";
import { countsAsFinished } from "@zeta/shared";
import { toSummary } from "../lib/games.ts";

/** The moment after finishing a game: hours played, and this year's total going up by one. */
export function FinishedGame({ entryId, open, onOpenChange }: { entryId: number | undefined; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { data = [] } = useQuery(libraryQuery());
  const entry = data.find((e) => e.id === entryId);
  if (!entry) return null;
  const year = new Date().getFullYear();
  const stats: FinishStat[] = [];
  if (entry.minutesPlayed) stats.push({ label: "Played", value: entry.minutesPlayed, from: 0, format: formatMinutes });
  // Not when it's left out of the total, or was finished in another year.
  if (countsAsFinished(entry, year)) {
    const total = data.filter((e) => countsAsFinished(e, year)).length;
    stats.push({ label: `Finished in ${year}`, value: total, from: total - 1 });
  }
  return <FinishMoment game={toSummary(entry)} open={open} onOpenChange={onOpenChange} stats={stats} />;
}
