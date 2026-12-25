import { useQuery } from "@tanstack/react-query";
import { MAX_NAME_LENGTH } from "@zeta/shared";
import { Chip, TextInput } from "@zeta/ui";
import { settingsQuery } from "../lib/api.ts";
import { fold } from "../lib/text.ts";
import { Field } from "./Field.tsx";

/** Common storefronts and formats; anything else can be typed in. */
export const STOREFRONTS = ["Steam", "Epic Games Store", "GOG", "PlayStation Store", "Nintendo eShop", "Xbox Store", "itch.io", "Physical"];

/** Platforms I own (Settings › What I own). Empty until loaded. */
export function useOwnedPlatforms() {
  return useQuery(settingsQuery()).data?.platforms ?? [];
}

/** One-tap picks under an input: tap to add or remove. */
export function OwnedChips({ label, values, selected, onToggle }: { label: string; values: string[]; selected: string[]; onToggle: (v: string) => void }) {
  if (!values.length) return null;
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {values.map((v) => (
        <Chip key={v} selected={selected.includes(v)} onClick={() => onToggle(v)} className="max-w-full">
          <span className="truncate">{v}</span>
        </Chip>
      ))}
    </div>
  );
}

/**
 * Store or format: type it, or tap one of my storefronts (the common ones until I pick mine in Settings).
 * Chips, not a datalist: Android may show a datalist only as keyboard suggestions, or not at all.
 */
export function StoreInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const mine = useQuery(settingsQuery()).data?.storefronts;
  // Nothing until loaded: the common ones would look like my own list was lost.
  const picks = mine?.length === 0 ? STOREFRONTS : (mine ?? []);
  // "steam", typed or imported, is the Steam chip.
  const picked = picks.find((p) => fold(p) === fold(value.trim()));
  return (
    <>
      <Field label={label}>
        <TextInput value={value} onChange={(e) => onChange(e.target.value)} maxLength={MAX_NAME_LENGTH} placeholder="Steam, Physical…" />
      </Field>
      <OwnedChips label="Stores and formats" values={picks} selected={picked ? [picked] : []} onToggle={(v) => onChange(v === picked ? "" : v)} />
    </>
  );
}
