import { isIsoDate, type LibraryEntry, localIsoDate, MAX_EARLIER_MINUTES } from "@zeta/shared";
import { Button, Chip, formatMinutes, HoursInput, Sheet, TextInput, useToast } from "@zeta/ui";
import { useState } from "react";
import { ErrorBanner } from "./ErrorBanner.tsx";
import { useEarlierPlaytime } from "../lib/games.ts";
import { useSaveError } from "../lib/useSaveError.ts";
import { Field } from "./Field.tsx";

export interface EarlierPlaytimeSheetProps {
  entry: LibraryEntry;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * "Earlier playtime": hours played before ZETA, as one total on the game.
 * Not a session: it counts toward Played and time to beat, never toward the
 * play log's days.
 */
export function EarlierPlaytimeSheet({ entry, open, onOpenChange }: EarlierPlaytimeSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Earlier playtime">
      {/* Radix unmounts the content once closed, so each open starts from the saved values. */}
      <EarlierForm entry={entry} onDone={() => onOpenChange(false)} />
    </Sheet>
  );
}

function EarlierForm({ entry, onDone }: { entry: LibraryEntry; onDone: () => void }) {
  const toast = useToast();
  const { save, remove } = useEarlierPlaytime(entry.id);
  const [minutes, setMinutes] = useState(entry.earlier?.minutes ?? 0);
  // Left blank, the server counts up to the day before the first logged session (or today).
  const [until, setUntil] = useState(entry.earlier?.until ?? "");
  const [startedOn, setStartedOn] = useState(entry.startedOn ?? "");

  // Steam's counter also holds the hours logged here: leave those out.
  // While Steam's hours count by themselves, copying them does nothing.
  const logged = entry.minutesLogged;
  const fromSteam = entry.steam?.minutes && !entry.steam.counted ? entry.steam.minutes - logged : 0;

  const error = useSaveError(save, remove);
  const busy = save.isPending || remove.isPending;
  const validDate = until === "" || isIsoDate(until);
  const submit = () => {
    if (minutes <= 0 || !validDate) return;
    const started = startedOn || null;
    save.mutate(
      { minutes, ...(until && { until }), ...(started !== entry.startedOn && { startedOn: started }) },
      {
        onSuccess: () => {
          onDone();
          toast({ text: `Saved ${formatMinutes(minutes)} of earlier playtime` });
        },
      },
    );
  };

  return (
    <form
      className="flex flex-col gap-5 pb-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Field label="Hours played before ZETA" group>
        <HoursInput
          label="Hours played before ZETA"
          minutes={minutes}
          onChange={setMinutes}
          max={MAX_EARLIER_MINUTES}
          extra={
            fromSteam > 0 && (
              <Chip selected={minutes === fromSteam} onClick={() => setMinutes(fromSteam)}>
                From Steam: {formatMinutes(fromSteam)}
              </Chip>
            )
          }
        />
        {fromSteam > 0 && logged > 0 && (
          <span className="text-small text-muted">
            Steam's {formatMinutes(entry.steam!.minutes!)}, less the {formatMinutes(logged)} you logged here.
          </span>
        )}
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Counted up to">
          <TextInput type="date" value={until} max={localIsoDate()} onChange={(e) => setUntil(e.target.value)} />
        </Field>
        <Field label="Started (optional)">
          <TextInput type="date" value={startedOn} max={localIsoDate()} onChange={(e) => setStartedOn(e.target.value)} />
        </Field>
      </div>

      <p className="text-small text-muted">
        {!until && "Left blank, it's counted up to the day before your first logged session, or today if there are none. "}
        {entry.steam?.counted ? "Played shows these plus your logged sessions, or your Steam hours if they're more." : "Adds to Played and time to beat."} It
        isn't a session, so it stays out of the play log and "this week".
      </p>

      <ErrorBanner title="Couldn't save" error={error} />

      <div className="flex gap-2">
        {entry.earlier && (
          <Button
            type="button"
            icon="trash"
            disabled={busy}
            onClick={() =>
              remove.mutate(undefined, {
                onSuccess: () => {
                  onDone();
                  toast({ text: "Removed earlier playtime" });
                },
              })
            }
          >
            Remove
          </Button>
        )}
        <Button type="submit" variant="primary" className="flex-1" disabled={busy || minutes <= 0 || !validDate}>
          {save.isPending ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
}
