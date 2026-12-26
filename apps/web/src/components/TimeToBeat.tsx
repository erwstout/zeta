import { hasTimeToBeat, type LibraryEntry, MAX_SESSION_MINUTES, type TimeToBeat as Times } from "@zeta/shared";
import { Button, formatMinutes, hoursText, parseHours, TextInput } from "@zeta/ui";
import { useState } from "react";
import { usePatchEntry } from "../lib/games.ts";
import { useLookupsOff } from "../lib/lookups.ts";
import { useReturnFocus } from "../lib/useReturnFocus.ts";
import { BAD_HOURS, Field, FieldError } from "./Field.tsx";
import { Section } from "./Section.tsx";

/**
 * Time to beat from IGDB (rushed, normal, 100%). Only when IGDB has none can
 * the player set their own estimate: decided, no override of IGDB values.
 */
export function TimeToBeat({ entry }: { entry: LibraryEntry }) {
  const ttb = entry.game.timeToBeat;
  if (hasTimeToBeat(ttb)) return <IgdbTimeToBeat times={ttb} />;
  return (
    <Section title="Time to beat">
      <CustomEstimate entry={entry} />
    </Section>
  );
}

/** IGDB's times, or nothing when it has none. */
export function IgdbTimeToBeat({ times }: { times: Times | null }) {
  if (!hasTimeToBeat(times)) return null;
  return (
    <Section title="Time to beat">
      <div className="flex flex-col gap-2">
        <dl className="grid grid-cols-3 gap-3 rounded-xl bg-surface p-4 text-center">
          {(
            [
              ["Rushed", times?.rushed],
              ["Normal", times?.normal],
              ["100%", times?.complete],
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
    </Section>
  );
}

function CustomEstimate({ entry }: { entry: LibraryEntry }) {
  const patch = usePatchEntry(entry.id);
  // While lookups are off, ZETA can't say what IGDB has.
  const off = useLookupsOff();
  const [editing, setEditing] = useState(false);
  const [hours, setHours] = useState("");
  const button = useReturnFocus(editing);
  const minutes = parseHours(hours);
  const valid = minutes !== null && minutes <= MAX_SESSION_MINUTES;

  const edit = () => {
    // From the saved number each time, not from what was typed and cancelled before.
    setHours(hoursText(entry.customTtbMinutes ?? 0));
    patch.reset();
    setEditing(true);
  };

  if (!editing) {
    return (
      <div className="flex items-center gap-3 rounded-xl bg-surface p-4">
        <div className="min-w-0 flex-1">
          {entry.customTtbMinutes ? (
            <>
              <div className="font-display text-heading font-extrabold">{formatMinutes(entry.customTtbMinutes)}</div>
              <div className="text-small text-muted">{off ? "Your estimate." : "Your estimate. IGDB has none for this game."}</div>
            </>
          ) : (
            <div className="text-muted">
              {off ? "No time to beat for this game. Add your own estimate." : "IGDB has no time to beat for this game. Add your own estimate."}
            </div>
          )}
        </div>
        <Button ref={button} size="sm" icon={entry.customTtbMinutes ? "edit" : "plus"} onClick={edit}>
          {entry.customTtbMinutes ? "Edit" : "Add"}
        </Button>
      </div>
    );
  }

  const save = (customTtbMinutes: number | null) => patch.mutate({ customTtbMinutes }, { onSuccess: () => setEditing(false) });

  return (
    <form
      className="flex flex-col gap-3 rounded-xl bg-surface p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) save(minutes);
      }}
    >
      <Field label="Estimated hours">
        <TextInput inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} autoFocus aria-invalid={hours !== "" && !valid} />
      </Field>
      {hours !== "" && !valid && <FieldError>{BAD_HOURS}</FieldError>}
      {patch.isError && <FieldError>{patch.error.message}</FieldError>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="primary" disabled={!valid || patch.isPending}>
          Save
        </Button>
        {entry.customTtbMinutes && (
          <Button type="button" size="sm" disabled={patch.isPending} onClick={() => save(null)}>
            Remove
          </Button>
        )}
        <Button type="button" size="sm" onClick={() => setEditing(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
