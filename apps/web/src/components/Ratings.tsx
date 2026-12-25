import type { GameRatings, OutsideRating } from "@zeta/shared";
import { cn } from "@zeta/ui";
import { plural } from "../lib/format.ts";
import { Section } from "./Section.tsx";

/** An average of fewer scores than this says little, so it is shown quieter. */
const FEW = 5;

/**
 * What critics and players think, from IGDB. Numbers and plain bars on
 * purpose: gold stars are only ever my own rating. Left out until someone has
 * rated the game.
 */
export function Ratings({ ratings: { critics, players } }: { ratings: GameRatings }) {
  if (!critics && !players) return null;
  return (
    <Section title="Ratings">
      <div className="flex flex-col gap-2">
        <dl className="grid grid-cols-2 gap-x-4 rounded-xl bg-surface p-4">
          <Score label="Critics" rating={critics} counted="review" />
          <Score label="Players" rating={players} counted="rating" />
        </dl>
        <p className="text-small text-muted">From IGDB, out of 100.</p>
      </div>
    </Section>
  );
}

function Score({ label, rating, counted }: { label: string; rating: OutsideRating | null; counted: string }) {
  const quiet = !rating || rating.count < FEW;
  return (
    <div className="min-w-0">
      <dt className="text-label font-bold uppercase text-muted">{label}</dt>
      <dd className="mt-1">
        <span className={cn("block font-display text-heading font-extrabold tabular-nums", quiet && "text-muted")}>
          {rating ? (
            <>
              {rating.score}
              <span className="sr-only"> out of 100, </span>
            </>
          ) : (
            <span aria-hidden>—</span>
          )}
        </span>
        <span aria-hidden className="mt-2 block h-1 overflow-hidden rounded-full bg-fg/10">
          <span className={cn("block h-full rounded-full", quiet ? "bg-fg/35" : "bg-fg/80")} style={{ width: `${rating?.score ?? 0}%` }} />
        </span>
        <span className="mt-2 block text-small text-muted">{rating ? plural(rating.count, counted) : `No ${counted}s yet`}</span>
      </dd>
    </div>
  );
}
