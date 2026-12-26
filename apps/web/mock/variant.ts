import { useSyncExternalStore } from "react";
export type Design = "row" | "button";
const files = import.meta.glob("./shots/*.webp", { eager: true, query: "?inline", import: "default" }) as Record<string, string>;
export const shots = Object.keys(files)
  .sort()
  .map((k) => files[k]!);
let design: Design = location.hash === "#button" ? "button" : "row";
const subs = new Set<() => void>();
export const pick = (d: Design) => {
  design = d;
  for (const s of subs) s();
};
export const useMock = () => ({
  shots,
  design: useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => design,
  ),
});
