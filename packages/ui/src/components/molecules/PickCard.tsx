import { cn } from "../../lib/utils";
import { Art } from "../atoms/Art";
import { Button } from "../atoms/Button";
import type { IconName } from "../atoms/Icon";
import { IconButton } from "../atoms/IconButton";

/** What a Discover pick card shows. */
export interface PickSummary {
  id: string;
  title: string;
  coverUrl?: string | null;
  /** Picks the placeholder scene when there is no art (see GameSummary.artSeed). */
  artSeed?: string;
  /** One line: why this pick. */
  why: string;
  releaseYear?: number | null;
  /** Not out yet: shows a "Coming soon" tag on the art. */
  comingSoon?: boolean;
  /** This pick's own action, in place of the row's (e.g. "Add to wishlist" for a game not out yet). */
  actionLabel?: string;
  actionIcon?: IconName;
  /** "ghost" for a quieter action (e.g. "In library"). */
  actionVariant?: "primary" | "ghost";
}

export interface PickCardProps {
  pick: PickSummary;
  /** The main action, e.g. "Add" or "Up next". */
  actionLabel: string;
  actionIcon?: IconName;
  onAction: (pick: PickSummary) => void;
  onOpen: (pick: PickSummary) => void;
  /** Leave out for no Hide button. */
  onHide?: (pick: PickSummary) => void;
  /** The action is running: its button is disabled. */
  busy?: boolean;
  /** Width in px, or "fill" to fill a grid cell. */
  width?: number | "fill";
  className?: string;
}

/** One Discover pick: art, title, why, the main action and (optional) Hide. Tap the art or title to open. */
export function PickCard({ pick, actionLabel, actionIcon = "plus", onAction, onOpen, onHide, busy, width = 148, className }: PickCardProps) {
  return (
    <article
      aria-label={pick.title}
      className={cn("flex shrink-0 flex-col gap-2", width === "fill" && "w-full min-w-0", className)}
      style={width === "fill" ? undefined : { width }}
    >
      <button type="button" onClick={() => onOpen(pick)} className="flex flex-col gap-2 rounded-lg text-left transition-transform active:scale-[0.98]">
        <span className="relative block">
          <Art src={pick.coverUrl} title={pick.title} seed={pick.artSeed} shape="cover" className="w-full" />
          {pick.comingSoon && (
            <span className="absolute left-2 top-2 rounded-full bg-shade/75 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-on-art backdrop-blur-sm">
              Coming soon
            </span>
          )}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-small font-semibold text-fg">{pick.title}</span>
          {/* Two lines kept even when shorter, so actions line up across a row. */}
          <span className="line-clamp-2 min-h-[2lh] text-[13px] leading-snug text-muted">{pick.why}</span>
        </span>
      </button>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant={pick.actionVariant ?? "primary"}
          icon={pick.actionIcon ?? actionIcon}
          disabled={busy}
          onClick={() => onAction(pick)}
          className="min-w-0 flex-1 px-2"
        >
          <span className="truncate">{pick.actionLabel ?? actionLabel}</span>
        </Button>
        {onHide && <IconButton icon="hide" label={`Hide ${pick.title}`} className="size-9 shrink-0" onClick={() => onHide(pick)} />}
      </div>
    </article>
  );
}
