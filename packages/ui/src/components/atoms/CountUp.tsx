import { useEffect, useRef, useState } from "react";
import { reducedMotion } from "../../lib/reducedMotion";

export interface CountUpProps {
  value: number;
  /** Count from here when it first shows. Left out: it only counts when the value changes. */
  from?: number;
  /** Whole numbers only are passed in. Keep it stable. */
  format?: (value: number) => string;
  /** Wait this long (ms) before counting. */
  delay?: number;
}

const COUNT_MS = 800;

/** A number that counts to its new value. Plain text, so it takes on the style around it. */
export function CountUp({ value, from, format = String, delay = 0 }: CountUpProps) {
  const [shown, setShown] = useState(from === undefined || reducedMotion() ? value : from);
  const at = useRef(shown);
  useEffect(() => {
    const start = at.current;
    if (start === value) return;
    const show = (n: number) => {
      at.current = n;
      setShown(n);
    };
    if (reducedMotion()) return show(value);
    let began: number | null = null;
    let frame = requestAnimationFrame(function step(now) {
      began ??= now + delay;
      const t = Math.min(1, Math.max(0, (now - began) / COUNT_MS));
      show(t === 1 ? value : Math.round(start + (value - start) * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value, delay]);
  return <>{format(shown)}</>;
}
