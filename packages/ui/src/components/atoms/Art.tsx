import { cva } from "class-variance-authority";
import { type CSSProperties, type SyntheticEvent, useState } from "react";
import { useBrokenPicture } from "../../lib/brokenPictures";
import { placeholderArt } from "../../lib/placeholderArt";
import { reducedMotion } from "../../lib/reducedMotion";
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
  /** Stored image URL. When missing, or when it doesn't load, a placeholder scene is picked from the title. */
  src?: string | null;
  /** Game title: drawn on the placeholder (showTitle), and picks its scene when there is no seed. */
  title: string;
  /** Picks the placeholder scene: `igdb:<id>` when known, so remakes with the same title differ. */
  seed?: string;
  shape?: "cover" | "square" | "avatar" | "hero";
  /** Width in px; height follows the shape. Leave out to fill the parent. */
  width?: number;
  /** Show the title over the placeholder (covers only). */
  showTitle?: boolean;
  /** For big art at the top of a page: load it first, not when it scrolls into view. */
  priority?: boolean;
  className?: string;
  style?: CSSProperties;
}

/** Art that shows this soon came from the browser's cache: no fade. */
const QUICK_MS = 120;

/** Says two covers are of the same game (`data-cover`), to move one page's cover to the next page's. */
const coverKey = (title: string, seed?: string) => seed ?? title;

/** Game art in every shape it appears. Decorative: the title is always in the text or button name next to it, so screen readers skip the art. */
export function Art({ src, title, seed, shape = "cover", width, showTitle, priority, className, style }: ArtProps) {
  const [broken, onBroken] = useBrokenPicture(src);
  const [mountedAt] = useState(() => performance.now());
  /** Art that took a moment fades in. Never hidden before it loads, so nothing can leave it invisible. */
  const fadeIn = (e: SyntheticEvent<HTMLImageElement>) => {
    if (performance.now() - mountedAt > QUICK_MS && !reducedMotion()) e.currentTarget.animate?.([{ opacity: 0 }, { opacity: 1 }], 240);
  };
  return (
    <span aria-hidden data-cover={shape === "hero" ? undefined : coverKey(title, seed)} className={cn(art({ shape }), className)} style={{ width, ...style }}>
      {src && !broken ? (
        <img
          src={src}
          alt=""
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : undefined}
          decoding="async"
          onLoad={fadeIn}
          onError={onBroken}
          className="absolute inset-0 size-full object-cover"
        />
      ) : (
        <>
          <span
            data-testid="placeholder-art"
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
