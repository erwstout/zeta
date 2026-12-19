import { hasTimeToBeat, type LibraryEntry } from "@zeta/shared";
import { Button, formatMinutes, SectionHeader, TextInput } from "@zeta/ui";
import { useState } from "react";
import { usePatchEntry } from "../lib/games.ts";
import { Field } from "./Field.tsx";

/**
 * Time to beat from IGDB (rushed, normal, 100%). Only when IGDB has none can
 * the player set their own estimate: decided, no override of IGDB values.
 */
export function TimeToBeat({ entry }: { entry: LibraryEntry }) {
  const ttb = entry.game.timeToBeat;
  return (
    <section className="flex flex-col gap-3">
      <SectionHeader title="Time to beat" />
      {hasTimeToBeat(ttb) ? (
        <div className="flex flex-col gap-2">
          <dl className="grid grid-cols-3 gap-3 rounded-xl bg-surface p-4 text-center">
            {(
              [
                ["Rushed", ttb?.rushed],
                ["Normal", ttb?.normal],
                ["100%", ttb?.complete],
              ] as const
            ).map(([label, minutes]) => (
              <div key={label}>
                <dt className="text-label font-bold uppercase text-muted">{label}</dt>
                <dd className="mt-1 font-display text-heading font-extrabold tabular-nums">{minutes ? formatMinutes(minutes) : "—"}</dd>
              </div>
            ))}
          </dl>
          <p className="text-small text-muted">From IGDB.</p>
        </div>
      ) : (
        <CustomEstimate entry={entry} />
      )}
    </section>
  );
}

function CustomEstimate({ entry }: { entry: LibraryEntry }) {
  const patch = usePatchEntry(entry.id);
  const [editing, setEditing] = useState(false);
  const [hours, setHours] = useState(entry.customTtbMinutes ? String(+(entry.customTtbMinutes / 60).toFixed(1)) : "");
  const parsed = Number(hours);
  const valid = hours.trim() !== "" && Number.isFinite(parsed) && Math.round(parsed * 60) >= 1 && parsed <= 10_000;

  if (!editing) {
    return (
      <div className="flex items-center gap-3 rounded-xl bg-surface p-4">
        <div className="min-w-0 flex-1">
          {entry.customTtbMinutes ? (
            <>
              <div className="font-display text-heading font-extrabold">{formatMinutes(entry.customTtbMinutes)}</div>
              <div className="text-small text-muted">Your estimate. IGDB has none for this game.</div>
            </>
          ) : (
            <div className="text-muted">IGDB has no time to beat for this game. Add your own estimate.</div>
          )}
        </div>
        <Button size="sm" icon={entry.customTtbMinutes ? "edit" : "plus"} onClick={() => setEditing(true)}>
          {entry.customTtbMinutes ? "Edit" : "Add"}
        </Button>
      </div>
    );
  }

  const save = (minutes: number | null) =>
    patch.mutate({ customTtbMinutes: minutes }, { onSuccess: () => setEditing(false) });

  return (
    <form
      className="flex flex-col gap-3 rounded-xl bg-surface p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) save(Math.round(parsed * 60));
      }}
    >
      <Field label="Estimated hours">
        <TextInput inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} autoFocus aria-invalid={hours !== "" && !valid} />
      </Field>
      {patch.isError && <p role="alert" className="text-small text-status-dropped">{patch.error.message}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="primary" disabled={!valid || patch.isPending}>Save</Button>
        {entry.customTtbMinutes && <Button type="button" size="sm" onClick={() => save(null)}>Remove</Button>}
        <Button type="button" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
      </div>
    </form>
  );
}
