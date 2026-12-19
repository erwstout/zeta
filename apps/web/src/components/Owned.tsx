import { useQuery } from "@tanstack/react-query";
import { Chip } from "@zeta/ui";
import { settingsQuery } from "../lib/api.ts";

/** Platforms and storefronts I own (Settings › What I own). Empty until loaded. */
export function useOwned() {
  const s = useQuery(settingsQuery()).data;
  return { platforms: s?.platforms ?? [], storefronts: s?.storefronts ?? [] };
}

/** Suggestions for a text input (`list={id}`). */
export function OwnedList({ id, values }: { id: string; values: string[] }) {
  return (
    <datalist id={id}>
      {values.map((v) => (
        <option key={v} value={v} />
      ))}
    </datalist>
  );
}

/** One-tap picks under an input: tap to add or remove. */
export function OwnedChips({ label, values, selected, onToggle }: { label: string; values: string[]; selected: string[]; onToggle: (v: string) => void }) {
  if (!values.length) return null;
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {values.map((v) => (
        <Chip key={v} selected={selected.includes(v)} onClick={() => onToggle(v)}>
          {v}
        </Chip>
      ))}
    </div>
  );
}
