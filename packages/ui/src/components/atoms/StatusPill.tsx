import { cva } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "../../lib/utils";
import { statusLabels, type GameStatus } from "../../theme/tokens";

/** Status pills: 16% fill, full-strength text. */
export const statusTone: Record<GameStatus, { fill: string; text: string; dot: string }> = {
  playing: { fill: "bg-status-playing/16", text: "text-status-playing", dot: "bg-status-playing" },
  backlog: { fill: "bg-status-backlog/16", text: "text-status-backlog", dot: "bg-status-backlog" },
  paused: { fill: "bg-status-paused/16", text: "text-status-paused", dot: "bg-status-paused" },
  completed: { fill: "bg-status-completed/16", text: "text-status-completed", dot: "bg-status-completed" },
  dropped: { fill: "bg-status-dropped/16", text: "text-status-dropped", dot: "bg-status-dropped" },
  wishlist: { fill: "bg-status-wishlist/16", text: "text-status-wishlist", dot: "bg-status-wishlist" },
};

const pill = cva("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-bold", {
  variants: {
    size: {
      sm: "px-[9px] py-1 text-[11px] leading-none",
      lg: "min-h-touch px-4 text-[14px]",
    },
  },
  defaultVariants: { size: "sm" },
});

export interface StatusPillProps extends HTMLAttributes<HTMLSpanElement> {
  status: GameStatus;
  size?: "sm" | "lg";
  /** On game art: uses the ground fill so it reads over any image. */
  onArt?: boolean;
}

/** The one status a game has. Never two at once. */
export function StatusPill({ status, size, onArt, className, children, ...props }: StatusPillProps) {
  const tone = statusTone[status];
  return (
    <span className={cn(pill({ size }), onArt ? "bg-bg" : tone.fill, tone.text, className)} {...props}>
      {children ?? statusLabels[status]}
    </span>
  );
}
