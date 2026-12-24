import { type ReactNode, useLayoutEffect, useRef } from "react";
import { cn } from "../../lib/utils";
import { reducedMotion } from "../../lib/reducedMotion";

export interface TabOption<V extends string | null = string> {
  value: V;
  label: string;
  /** Nothing under it right now: dimmed, but still works. Read out after the label, e.g. "no picks". */
  empty?: string;
}

export interface TabRowProps<V extends string | null = string> {
  options: readonly TabOption<V>[];
  value: V;
  onChange: (value: V) => void;
  "aria-label": string;
  /** Goes after the last tab and scrolls with it, e.g. a TabRowButton. */
  end?: ReactNode;
  /** Change it to bring the chosen tab back into view, e.g. after a router put back an old scroll position. */
  placeKey?: unknown;
  className?: string;
}

/** Width of the fade at the right edge, in px. Matches the mask and paddings below. */
const FADE = 28;
/** How much of the tab before the chosen one stays in sight, when there is room. */
const LEAD = 60;

const tab = "relative flex min-h-12 shrink-0 items-center gap-1.5 whitespace-nowrap text-body font-semibold outline-offset-[-2px] transition-colors";

/** One line of underlined tabs. Scrolls sideways, fades out at the right edge, and keeps the chosen tab in view. */
export function TabRow<V extends string | null = string>({ options, value, onChange, end, placeKey, className, ...rest }: TabRowProps<V>) {
  const ref = useRef<HTMLDivElement>(null);
  const shown = useRef(false);
  const count = options.length;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new choice, or tabs that just loaded, can move the chosen one
  useLayoutEffect(() => {
    const row = ref.current;
    const chosen = row?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (!row || !chosen) return;
    // Only the row moves, never the page. A wide tab gets less lead, so its end clears the fade.
    const box = chosen.getBoundingClientRect();
    const lead = Math.min(LEAD, Math.max(0, row.clientWidth - FADE - box.width));
    const left = row.scrollLeft + box.left - row.getBoundingClientRect().left - lead;
    // Placed at once the first time; after that, it glides.
    row.scrollTo?.({ left, behavior: shown.current && !reducedMotion() ? "smooth" : "instant" });
    shown.current = true;
  }, [value, count, placeKey]);
  return (
    <div
      ref={ref}
      role="group"
      aria-label={rest["aria-label"]}
      // Browsers leave a half-hidden tab where it is when the keyboard reaches it.
      onFocus={(e) => {
        if (e.target.matches(":focus-visible")) e.target.scrollIntoView?.({ inline: "nearest", block: "nearest" });
      }}
      className={cn(
        "flex min-w-0 gap-5 overflow-x-auto scroll-px-[28px] pr-[28px] [mask-image:linear-gradient(to_right,#000_calc(100%-28px),transparent)]",
        className,
      )}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value ?? ""}
            type="button"
            aria-pressed={on}
            aria-label={o.empty ? `${o.label}, ${o.empty}` : undefined}
            onClick={() => onChange(o.value)}
            className={cn(
              tab,
              on
                ? "text-fg after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:rounded-full after:bg-accent after:content-['']"
                : "text-muted hover:text-fg",
              !on && o.empty && "opacity-75",
            )}
          >
            {o.label}
          </button>
        );
      })}
      {end}
    </div>
  );
}

/** An action that sits among the tabs, e.g. "All genres". */
export function TabRowButton({ onClick, className, children }: { onClick: () => void; className?: string; children: ReactNode }) {
  return (
    <button type="button" aria-haspopup="dialog" onClick={onClick} className={cn(tab, "text-muted hover:text-fg", className)}>
      {children}
    </button>
  );
}
