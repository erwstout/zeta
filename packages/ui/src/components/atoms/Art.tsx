import { cva } from "class-variance-authority";
import type { CSSProperties } from "react";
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
  /** Stored image URL. When missing, a placeholder is drawn from the title. */
  src?: string | null;
  /** Game title: used for alt text and the placeholder. */
  title: string;
  shape?: "cover" | "square" | "avatar" | "hero";
  /** Width in px; height follows the shape. Leave out to fill the parent. */
  width?: number;
  /** Show the title over the placeholder (covers only). */
  showTitle?: boolean;
  className?: string;
  style?: CSSProperties;
}

/** Game art in every shape it appears. */
export function Art({ src, title, shape = "cover", width, showTitle, className, style }: ArtProps) {
  return (
    <span className={cn(art({ shape }), className)} style={{ width, ...style }}>
      {src ? (
        <img src={src} alt={title} loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover" />
      ) : (
        <>
          <span role="img" aria-label={title} className="absolute inset-0" style={{ background: placeholderArt(title) }} />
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

/** Deterministic gradient from a title, so a game without art still has a stable look. */
export function placeholderArt(title: string) {
  let h = 0;
  for (let i = 0; i < title.length; i++) h = (h * 31 + title.charCodeAt(i)) >>> 0;
  const a = h % 360;
  const b = (a + 40 + (h % 80)) % 360;
  const sun = 20 + (h % 60);
  return `radial-gradient(circle at ${sun}% 30%, hsl(${a} 90% 80% / .9) 0 10%, transparent 10.5%), linear-gradient(180deg, hsl(${a} 70% 60%) 0%, hsl(${b} 55% 38%) 55%, hsl(${b} 50% 14%) 100%)`;
}
