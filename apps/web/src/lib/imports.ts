import type { ImportCandidate, ImportItem, ImportJobSummary, ImportTarget } from "@zeta/shared";
import { formatMinutes, statusLabels } from "@zeta/ui";

export const sourceLabels: Record<ImportJobSummary["source"], string> = { steam: "Steam", backloggd: "Backloggd", playnite: "Playnite", csv: "CSV" };

export const jobStatusLabels: Record<ImportJobSummary["status"], string> = {
  pending: "Starting",
  running: "Matching",
  review: "Ready to review",
  applying: "Adding games",
  done: "Done",
  failed: "Failed",
};

/** A target as a Select value: "entry:12", "igdb:34", "manual", "skip". */
export const targetValue = (t: ImportTarget) => (t.type === "entry" ? `entry:${t.entryId}` : t.type === "igdb" ? `igdb:${t.igdbId}` : t.type);

export function parseTargetValue(value: string): ImportTarget {
  const [type, id] = value.split(":");
  if (type === "entry") return { type, entryId: Number(id) };
  if (type === "igdb") return { type, igdbId: Number(id) };
  return type === "manual" ? { type: "manual" } : { type: "skip" };
}

const yearOf = (c: ImportCandidate) => (c.releaseYear ? ` (${c.releaseYear})` : "");

/** What picking a candidate sets as the target. */
const candidateTarget = (c: ImportCandidate): ImportTarget => (c.type === "entry" ? { type: "entry", entryId: c.entryId } : { type: "igdb", igdbId: c.igdbId });

/** What each choice does, in words. IGDB's games are only offered while lookups are on: they can't be added without it. */
export function targetOptions(item: ImportItem, lookups: boolean): { value: string; label: string }[] {
  const options = item.candidates
    .filter((c) => lookups || c.type === "entry")
    .map((c) => ({
      value: targetValue(candidateTarget(c)),
      label:
        c.type === "entry" ? `Merge into my “${c.title}”${c.platforms.length ? ` · ${c.platforms.join(", ")}` : ""}` : `Add “${c.title}”${yearOf(c)} from IGDB`,
    }));
  options.push({ value: "manual", label: "Add by hand" }, { value: "skip", label: "Skip" });
  // The current target is always offered, even if it isn't a candidate.
  const current = targetValue(item.target);
  if (!options.some((o) => o.value === current))
    options.unshift({
      value: current,
      label: current.startsWith("entry") ? "Merge into a game in my library" : lookups ? "Add from IGDB" : "Needs game lookups",
    });
  return options;
}

/** The candidate the item points at now, for its cover. */
export const chosenCandidate = (item: ImportItem) => item.candidates.find((c) => targetValue(candidateTarget(c)) === targetValue(item.target));

/**
 * Why an item needs a look. Reasons that tell what IGDB answered are left out while lookups are off.
 * By their text, so it also works for imports saved before: each of those names IGDB, and the ones about my library never do.
 */
export const shownReason = ({ reason }: ImportItem, lookups: boolean) => (lookups || !reason?.includes("IGDB") ? reason : null);

/** "PC · Completed · 25h on Steam · ★4.5" */
export function rowDetails(item: ImportItem): string {
  const r = item.row;
  return [
    r.platform,
    r.releaseYear && String(r.releaseYear),
    r.status && statusLabels[r.status],
    r.storefront,
    r.steamMinutes ? `${formatMinutes(r.steamMinutes)} on Steam` : undefined,
    r.minutesPlayed ? `${formatMinutes(r.minutesPlayed)} played` : undefined,
    r.rating ? `★${r.rating / 2}` : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** How many will be added, merged and skipped. */
export function plan(items: ImportItem[]) {
  const out = { add: 0, merge: 0, skip: 0 };
  for (const it of items) {
    if (it.target.type === "skip") out.skip++;
    else if (it.target.type === "entry") out.merge++;
    else out.add++;
  }
  return out;
}
