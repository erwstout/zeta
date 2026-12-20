import { cva } from "class-variance-authority";
import type { CSSProperties } from "react";
import { placeholderArt } from "../../lib/placeholderArt";
import { cn } from "../../lib/utils";

const art = cva("relative block shrink-0 overflow-hidden bg-raised", {
  variants: {
    shape: {
      cover: "aspect-[3/4] rounded-lg",
      square: "aspect-square rounded-md",
      avatar: "aspect-square rounded-full",
      hero: "rounded-none",
    },
  },
  defaultVariants: { shape: "cover" },
});

export interface ArtProps {
  /** Stored image URL. When missing, a placeholder scene is picked from the title. */
  src?: string | null;
  /** Game title: used for alt text, and to pick the placeholder when there is no seed. */
  title: string;
  /** Picks the placeholder scene: `igdb:<id>` when known, so remakes with the same title differ. */
  seed?: string;
  shape?: "cover" | "square" | "avatar" | "hero";
  /** Width in px; height follows the shape. Leave out to fill the parent. */
  width?: number;
  /** Show the title over the placeholder (covers only). */
  showTitle?: boolean;
  className?: string;
  style?: CSSProperties;
}

/** Game art in every shape it appears. */
export function Art({ src, title, seed, shape = "cover", width, showTitle, className, style }: ArtProps) {
  return (
    <span className={cn(art({ shape }), className)} style={{ width, ...style }}>
      {src ? (
        <img src={src} alt={title} loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover" />
      ) : (
        <>
          <span
            role="img"
            aria-label={title}
            className="absolute inset-0"
            style={{ background: placeholderArt(seed ?? title), "--art-tile": artTile(shape, width) } as CSSProperties}
          />
          {showTitle && shape === "cover" && (
            <>
              <span className="scrim-hero absolute inset-0" />
              <span className="absolute inset-x-2.5 bottom-2 font-display text-[13px] font-extrabold uppercase leading-[0.95] text-on-art [text-shadow:0_1px_8px_rgb(0_0_0/0.5)]">
                {title}
              </span>
            </>
          )}
        </>
      )}
    </span>
  );
}

/** Scale for the scenes' pixel tiles: larger on heroes, smaller on thumbs (a 160px cover is 1). */
function artTile(shape: ArtProps["shape"], width: number | undefined) {
  if (shape === "hero") return 2;
  if (width === undefined) return 1;
  return Math.min(1, Math.max(0.25, width / 160));
}
