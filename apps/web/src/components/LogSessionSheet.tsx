import { useQuery } from "@tanstack/react-query";
import { isIsoDate, type LibraryEntry, localIsoDate, MAX_DAY_MINUTES, MAX_SESSION_NOTE_LENGTH, type PlaySession } from "@zeta/shared";
import { Banner, Button, Checkbox, DurationStepper, formatMinutes, GameRow, NativeSelect, Sheet, statusLabels, Textarea, TextInput, useToast } from "@zeta/ui";
import { useState } from "react";
import { useAppActions } from "../lib/actions.tsx";
import { libraryQuery } from "../lib/api.ts";
import { formatDate } from "../lib/format.ts";
import { byTitle, countedSteamMinutes, toSummary } from "../lib/games.ts";
import { useDeleteSession, useLogSession, usePatchSession } from "../lib/sessions.ts";
import { ConfirmSheet } from "./ConfirmSheet.tsx";
import { Field } from "./Field.tsx";
import { PartFailed } from "./QueryView.tsx";

export interface LogSessionSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The game to log for. Left out: pick one (games you're playing first). */
  entryId?: number;
  /** Edit this session instead of logging a new one. */
  session?: PlaySession;
}

/** The games to pick from by status, what I'm playing first, A–Z within each. */
const pickOrder: LibraryEntry["status"][] = ["playing", "paused", "backlog", "wishlist", "completed", "dropped"];

const pickGroups = (entries: LibraryEntry[]) =>
  pickOrder.flatMap((status) => {
    const options = entries
      .filter((e) => e.status === status)
      .sort(byTitle)
      .map((e) => ({ value: String(e.id), label: e.game.title }));
    return options.length ? [{ label: statusLabels[status], options }] : [];
  });

/**
 * "Log session": date, time played, a note and "I finished it". Opens from
 * anywhere (Home, game page, play log).
 */
export function LogSessionSheet(props: LogSessionSheetProps) {
  const { open, onOpenChange, session } = props;
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={session ? "Edit session" : "Log session"}>
      {/* Radix unmounts the content once it has animated closed, so each open starts a fresh form. */}
      <LogSessionForm key={session?.id ?? props.entryId ?? "pick"} {...props} />
    </Sheet>
  );
}

function LogSessionForm({ onOpenChange, entryId, session }: LogSessionSheetProps) {
  const library = useQuery(libraryQuery());
  const toast = useToast();
  const { celebrate } = useAppActions();
  const log = useLogSession();
  const patch = usePatchSession();
  const del = useDeleteSession();

  const [gameId, setGameId] = useState<number | undefined>(session?.entryId ?? entryId);
  const [playedOn, setPlayedOn] = useState(session?.playedOn ?? localIsoDate());
  /** The time as I set it, or null while it's still the preset. */
  const [pickedMinutes, setPickedMinutes] = useState(session ? (session.minutes ?? 0) : null);
  const [note, setNote] = useState(session?.note ?? "");
  const [finished, setFinished] = useState(session?.finished ?? false);
  /** Delete was tapped: ask once more. */
  const [deleting, setDeleting] = useState(false);

  const entries = library.data ?? [];
  const game = entries.find((e) => e.id === gameId);
  const onSteam = !!game && countedSteamMinutes(game) > 0;
  // Steam already counts the time, so a note or a finish shouldn't add an hour.
  const minutes = pickedMinutes ?? (onSteam ? 0 : 60);
  const fixedGame = session || entryId !== undefined;
  const error = log.error ?? patch.error;
  const busy = log.isPending || patch.isPending || del.isPending;
  const validDate = isIsoDate(playedOn);
  const title = game?.game.title ?? session?.game.title ?? "game";

  const save = () => {
    if (!gameId || !validDate) return;
    const body = { playedOn, minutes: minutes > 0 ? minutes : null, note: note.trim() || null, finished };
    // Finishing it again, or fixing the log, is no news.
    const news = finished && !session?.finished && game?.status !== "completed";
    const done = () => {
      onOpenChange(false);
      if (news) celebrate(gameId);
      else if (session) toast({ text: "Session updated" });
      else if (finished) toast({ text: `Marked ${title} completed` });
      else toast({ text: body.minutes ? `Logged ${formatMinutes(body.minutes)} of ${title}` : `Logged a session of ${title}` });
    };
    if (session) patch.mutate({ id: session.id, ...body }, { onSuccess: done });
    else log.mutate({ entryId: gameId, ...body }, { onSuccess: done });
  };

  return (
    <form
      className="flex flex-col gap-5 pb-2"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {fixedGame ? (
        game ? (
          <GameRow game={toSummary(game)} variant="picker" />
        ) : (
          <p className="font-semibold">{title}</p>
        )
      ) : library.isLoadingError ? (
        <PartFailed title="Couldn't load your library" query={library} />
      ) : (
        <Field label="Game" group>
          <NativeSelect
            aria-label="Game"
            placeholder={library.isPending ? "Loading…" : entries.length ? "Pick a game" : "Your library is empty"}
            value={gameId ? String(gameId) : ""}
            onValueChange={(v) => setGameId(Number(v))}
            groups={pickGroups(entries)}
          />
        </Field>
      )}

      <Field label="Date">
        <TextInput type="date" value={playedOn} max={localIsoDate()} required onChange={(e) => setPlayedOn(e.target.value)} />
      </Field>

      <Field label="Time played" group>
        <DurationStepper minutes={minutes} onChange={(m) => setPickedMinutes(Math.min(MAX_DAY_MINUTES, m))} />
        <span className="text-small text-muted">
          {session?.fromSteam
            ? "Added by Steam playtime sync. If you play more that day, it's added to this."
            : onSteam
              ? "Your Steam hours already count, so leave this at 0m for time played on Steam. Time played elsewhere raises Played once your play log and earlier hours pass Steam's total."
              : "Leave at 0m if you didn't keep track."}
        </span>
      </Field>

      <Field label="Note">
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={MAX_SESSION_NOTE_LENGTH}
          placeholder="What happened? Where did you leave off?"
        />
      </Field>

      {/* biome-ignore lint/a11y/noLabelWithoutControl: the Checkbox inside is the control */}
      <label className="flex min-h-touch cursor-pointer items-center gap-3">
        <Checkbox checked={finished} onCheckedChange={(v) => setFinished(v === true)} />
        <span>
          <span className="block font-semibold">I finished it</span>
          <span className="block text-small text-muted">
            {session?.finished && !finished
              ? "The game stays completed. Change its status on the game page to undo."
              : "Marks the game completed on this date."}
          </span>
        </span>
      </label>

      {error && (
        <Banner tone="warn" title="Couldn't save">
          {error.message}
        </Banner>
      )}

      <div className="flex gap-2">
        {session && (
          <Button type="button" icon="trash" disabled={busy} onClick={() => setDeleting(true)}>
            Delete
          </Button>
        )}
        <Button type="submit" variant="primary" icon="check" className="flex-1" disabled={busy || !gameId || !validDate}>
          {session ? "Save" : "Log session"}
        </Button>
      </div>
      {session && (
        <ConfirmSheet
          open={deleting}
          onOpenChange={setDeleting}
          title="Delete this session?"
          description={`${formatDate(session.playedOn)}, ${title}. This can't be undone.`}
          action="Delete"
          pending={del.isPending}
          error={del.error}
          onConfirm={() =>
            del.mutate(session.id, {
              onSuccess: () => {
                onOpenChange(false);
                toast({ text: "Session deleted" });
              },
            })
          }
        />
      )}
    </form>
  );
}
