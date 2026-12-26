import { useListMotion } from "../../lib/useListMotion";
import { useSettling } from "../../lib/useSettling";
import { cn } from "../../lib/utils";
import type { GameSummary } from "../../types/game";
import { Button } from "../atoms/Button";
import { GameCover } from "../molecules/GameCover";
import { SectionHeader } from "../molecules/MetaGrid";

export interface UpNextStripProps {
  /** Queue order. Only the first five show. */
  games: GameSummary[];
  onStart: (game: GameSummary) => void;
  /** A game is being started: the button waits. */
  starting?: boolean;
  onOpen?: (game: GameSummary) => void;
  onSeeAll?: () => void;
  className?: string;
}

/** Home's peek at the queue: first five covers, with Start on the first. */
export function UpNextStrip({ games, onStart, starting, onOpen, onSeeAll, className }: UpNextStripProps) {
  const list = useListMotion<HTMLOListElement>();
  const shown = games.slice(0, 5);
  const first = shown[0];
  // Once a game starts, this button is for the next one.
  const settling = useSettling(first?.id);
  return (
    <section aria-label="Up next" className={cn("flex flex-col gap-3", className)}>
      <SectionHeader title="Up next" action={onSeeAll && { label: "See all", onClick: onSeeAll }} />
      {shown.length === 0 ? (
        <p className="rounded-xl bg-surface p-4 text-small text-muted">Your queue is empty. Add games from your backlog.</p>
      ) : (
        <>
          <ol ref={list} className="-mx-5 flex gap-3 overflow-x-auto px-5 pb-1">
            {shown.map((g, i) => (
              <li key={g.id} className="shrink-0">
                <GameCover game={{ ...g, queuePosition: i + 1 }} badge="queue" width={104} onPress={onOpen} />
              </li>
            ))}
          </ol>
          {first && (
            <Button variant="ghost" icon="play" disabled={starting} onClick={() => !settling() && onStart(first)}>
              <span className="min-w-0 truncate">Start {first.title}</span>
            </Button>
          )}
        </>
      )}
    </section>
  );
}
