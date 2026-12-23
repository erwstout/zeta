import { cn } from "../../lib/utils";
import { Art } from "../atoms/Art";
import { Button } from "../atoms/Button";
import type { IconName } from "../atoms/Icon";
import { IconButton } from "../atoms/IconButton";
import type { PickSummary } from "./PickCard";

export interface PickTileProps {
  pick: PickSummary;
  actionLabel: string;
  actionIcon?: IconName;
  onAction: (pick: PickSummary) => void;
  onOpen: (pick: PickSummary) => void;
  onHide: (pick: PickSummary) => void;
  busy?: boolean;
  className?: string;
}

/** A compact, side-by-side pick: small art, title, why, the action and Hide. For games I already own. */
export function PickTile({ pick, actionLabel, actionIcon = "queue", onAction, onOpen, onHide, busy, className }: PickTileProps) {
  return (
    <article aria-label={pick.title} className={cn("flex w-72 shrink-0 items-center gap-3 rounded-xl bg-surface p-3", className)}>
      <Art src={pick.coverUrl} title={pick.title} seed={pick.artSeed} shape="cover" width={64} className="rounded-md" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <button type="button" onClick={() => onOpen(pick)} className="truncate text-left text-small font-bold text-fg">
          {pick.title}
        </button>
        <span className="line-clamp-2 text-small text-muted">{pick.why}</span>
        <div className="mt-1 flex items-center gap-1.5">
          <Button size="sm" variant="primary" icon={actionIcon} disabled={busy} onClick={() => onAction(pick)} className="min-h-touch px-3">
            {actionLabel}
          </Button>
          <IconButton icon="hide" label={`Hide ${pick.title}`} className="size-touch" onClick={() => onHide(pick)} />
        </div>
      </div>
    </article>
  );
}
