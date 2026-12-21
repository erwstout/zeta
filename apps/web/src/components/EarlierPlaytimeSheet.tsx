import { useQuery } from "@tanstack/react-query";
import { type LibraryEntry, localIsoDate, MAX_SESSION_MINUTES } from "@zeta/shared";
import { Banner, Button, Chip, formatMinutes, HoursInput, Sheet, TextInput, useToast } from "@zeta/ui";
import { useState } from "react";
import { timelineQuery } from "../lib/api.ts";
import { loggedMinutes, useEarlierPlaytime } from "../lib/games.ts";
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

/** The day before a date, YYYY-MM-DD. */
function dayBefore(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function EarlierForm({ entry, onDone }: { entry: LibraryEntry; onDone: () => void }) {
  const toast = useToast();
  const { save, remove } = useEarlierPlaytime(entry.id);
  // Up to the day before the first logged session, so the two don't overlap.
  const sessions = useQuery(timelineQuery({ entryId: entry.id, limit: 500 }));
  const firstLogged = sessions.data?.at(-1)?.playedOn;
  const [minutes, setMinutes] = useState(entry.earlier?.minutes ?? 0);
  const [until, setUntil] = useState<string | null>(entry.earlier?.until ?? null);
  const untilShown = until ?? (firstLogged ? dayBefore(firstLogged) : localIsoDate());
  const [startedOn, setStartedOn] = useState(entry.startedOn ?? "");

  // Steam's counter also holds the hours logged here: leave those out.
  const logged = loggedMinutes(entry);
  const fromSteam = entry.steam?.minutes ? entry.steam.minutes - logged : 0;

  const error = save.error ?? remove.error;
  const busy = save.isPending || remove.isPending;
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(untilShown);
  const submit = () => {
    if (minutes <= 0 || !validDate) return;
    const started = startedOn || null;
    save.mutate(
      { minutes, until: untilShown, ...(started !== entry.startedOn && { startedOn: started }) },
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
          max={MAX_SESSION_MINUTES}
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
          <TextInput type="date" value={untilShown} max={localIsoDate()} required onChange={(e) => setUntil(e.target.value)} />
        </Field>
        <Field label="Started (optional)">
          <TextInput type="date" value={startedOn} max={localIsoDate()} onChange={(e) => setStartedOn(e.target.value)} />
        </Field>
      </div>

      <p className="text-small text-muted">
        Adds to Played and time to beat. It isn't a session, so it stays out of the play log and "this week".
      </p>

      {error && <Banner tone="warn" title="Couldn't save">{error.message}</Banner>}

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
