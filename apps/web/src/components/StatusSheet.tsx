import type { GameStatus } from "@zeta/shared";
import { gameStatuses, Sheet, StatusOption } from "@zeta/ui";

const hints: Record<GameStatus, string> = {
  playing: "Playing it now",
  backlog: "Own it, haven't started",
  paused: "Started, on hold",
  completed: "Finished it",
  dropped: "Not going back",
  wishlist: "Want it, don't own it",
};

export interface StatusSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Current status, if all chosen games share one. */
  value?: GameStatus;
  onPick: (status: GameStatus) => void;
  title?: string;
}

/** Pick one status. Picking closes the sheet. */
export function StatusSheet({ open, onOpenChange, value, onPick, title = "Status" }: StatusSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={title}>
      <div role="radiogroup" aria-label="Status" className="flex flex-col gap-1">
        {gameStatuses.map((s) => (
          <StatusOption
            key={s}
            status={s}
            hint={hints[s]}
            selected={s === value}
            onSelect={() => {
              onPick(s);
              onOpenChange(false);
            }}
          />
        ))}
      </div>
    </Sheet>
  );
}
