import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "../../lib/utils";

export interface MoreTextProps {
  children: string;
  className?: string;
}

/** Text cut to four lines, with "Read more" when there is more. Give it a `key` per text, so a new one starts closed. */
export function MoreText({ children, className }: MoreTextProps) {
  const text = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);

  // Only while closed: opened text always fits, and "Show less" has to stay.
  // biome-ignore lint/correctness/useExhaustiveDependencies: other text can need another answer
  useLayoutEffect(() => {
    const el = text.current;
    if (!el || open) return;
    const measure = () => setCut(el.scrollHeight > el.clientHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const resize = new ResizeObserver(measure);
    resize.observe(el);
    return () => resize.disconnect();
  }, [open, children]);

  return (
    <div className={className}>
      <p ref={text} className={cn("text-small text-muted", !open && "line-clamp-4")}>
        {children}
      </p>
      {cut && (
        <button type="button" onClick={() => setOpen(!open)} className="-mb-2 min-h-touch pr-4 text-left text-small font-bold text-fg">
          {open ? "Show less" : "Read more"}
        </button>
      )}
    </div>
  );
}
