import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

export interface HeroSheetProps {
  children: ReactNode;
  className?: string;
}

/**
 * The details under a hero, drawn as a sheet: rounded top corners, sliding up over the hero's bottom edge
 * by --spacing-sheet-overlap. Put it right after a NowPlayingHero or GameHero with `overlap` set, so the
 * hero leaves room for it. Give the hero square bottom corners so the sheet's corners sit on the art.
 * Under a collapsing GameHero the corners square off as it collapses, so the sheet meets the bar flush.
 */
/** rounded-t-2xl, squared off as a collapsing GameHero collapses (useHeroCollapse writes --hero-p). */
const radius = "calc(var(--radius-2xl) * (1 - var(--hero-p, 0)))";

export function HeroSheet({ children, className }: HeroSheetProps) {
  return (
    <div
      className={cn("relative z-10 -mt-sheet-overlap bg-bg pt-6", className)}
      style={{ borderTopLeftRadius: radius, borderTopRightRadius: radius }}
    >
      {children}
    </div>
  );
}
