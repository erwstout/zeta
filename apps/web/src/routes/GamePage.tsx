import { useQuery } from "@tanstack/react-query";
import { useCanGoBack, useNavigate, useRouter } from "@tanstack/react-router";
import type { ArtKind, LibraryEntry } from "@zeta/shared";
import {
  Banner, Button, formatMinutes, GameHero, HeroSheet, Icon, IconButton, MetaGrid, ProgressBar, SectionHeader, Sheet, StarRating, Textarea, useToast,
} from "@zeta/ui";
import { useEffect, useRef, useState } from "react";
import { Addons } from "../components/Addons.tsx";
import { EarlierPlaytimeSheet } from "../components/EarlierPlaytimeSheet.tsx";
import { EditGameSheet } from "../components/EditGameSheet.tsx";
import { EmptyState } from "../components/EmptyState.tsx";
import { StatusSheet } from "../components/StatusSheet.tsx";
import { TimeToBeat } from "../components/TimeToBeat.tsx";
import { useAppActions } from "../lib/actions.tsx";
import { entryQuery, timelineQuery } from "../lib/api.ts";
import { formatDate, loggedMinutes, toSummary, useCompletedToast, useCustomArt, useDeleteEntry, useRestoreArt, usePatchEntry } from "../lib/games.ts";
import { useAddToUpNext, useRemoveFromUpNext } from "../lib/upNext.ts";

/** One game: hero, status, my details, time to beat, notes, play log, about. */
export function GamePage({ id }: { id: number }) {
  const entry = useQuery(entryQuery(id));
  const title = entry.data?.game.title;
  useEffect(() => {
    if (title) document.title = `${title} · ZETA`;
  }, [title]);

  if (entry.isPending) return <p className="text-muted">Loading…</p>;
  if (entry.isError) {
    return (
      <EmptyState icon="library" title="Game not found">
        It may have been deleted.
      </EmptyState>
    );
  }
  return <GameDetails entry={entry.data} />;
}

function GameDetails({ entry }: { entry: LibraryEntry }) {
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const navigate = useNavigate();
  const toast = useToast();
  const completedToast = useCompletedToast();
  const patch = usePatchEntry(entry.id);
  const actions = useAppActions();
  const [sheet, setSheet] = useState<"status" | "edit" | "delete" | "earlier" | null>(null);
  const game = toSummary(entry);
  const back = () => (canGoBack ? router.history.back() : void navigate({ to: "/library" }));

  return (
    <div className="flex flex-col">
      <GameHero
        game={game}
        onBack={back}
        actions={<IconButton variant="overlay" icon="edit" label="Edit details" onClick={() => setSheet("edit")} />}
        overlap
        collapse
        className="-mx-5 -mt-6 md:mx-0 md:mt-0 md:rounded-t-[calc(var(--radius-2xl)*(1-var(--hero-p,0)))]"
      />

      <HeroSheet className="-mx-5 flex flex-col gap-8 px-5 md:mx-0 md:px-0">
        <section className="flex flex-wrap items-center gap-3">
          <Button variant="primary" icon="play" onClick={() => actions.logSession({ entryId: entry.id })}>Log session</Button>
          <Button onClick={() => setSheet("status")}>Change status</Button>
          <UpNextButton entry={entry} />
          <StarRating
            label="My rating"
            value={entry.rating ? entry.rating / 2 : 0}
            onChange={(v) => patch.mutate({ rating: v ? Math.round(v * 2) : null })}
          />
        </section>
        {patch.isError && <Banner tone="warn" title="Couldn't save">{patch.error.message}</Banner>}

        <section className="flex flex-col gap-3">
          <SectionHeader title="My details" action={{ label: "Edit", onClick: () => setSheet("edit") }} />
          <MetaGrid
            items={[
              { label: "Platform", value: entry.platforms.join(", ") || "—" },
              { label: "Store", value: entry.storefront ?? "—" },
              { label: "Played", value: <Played entry={entry} /> },
              ...(entry.steam ? [{ label: "On Steam", value: entry.steam.minutes ? formatMinutes(entry.steam.minutes) : "Not played" }] : []),
              { label: "Added", value: formatDate(entry.createdAt) },
              { label: "Started", value: formatDate(entry.startedOn) },
              { label: "Finished", value: <Finished entry={entry} /> },
            ]}
          />
        </section>

        <TimeToBeat entry={entry} />
        <Notes entry={entry} />
        <PlayLog entry={entry} onEarlier={() => setSheet("earlier")} />
        <About entry={entry} />
        <Addons entry={entry} />

        <section className="flex flex-col gap-3">
          <SectionHeader title="Manage" />
          <ArtButtons entry={entry} kind="cover" />
          <ArtButtons entry={entry} kind="hero" />
          {entry.game.source === "igdb" && <RestoreArtButton entry={entry} />}
          <div>
            <Button icon="trash" onClick={() => setSheet("delete")}>Delete game</Button>
          </div>
        </section>
      </HeroSheet>

      <StatusSheet
        open={sheet === "status"}
        onOpenChange={(o) => setSheet(o ? "status" : null)}
        value={entry.status}
        onPick={(status) =>
          patch.mutate(
            { status },
            {
              onSuccess: (saved) => {
                if (status === "completed" && entry.status !== "completed") completedToast(`Marked ${saved.game.title} completed`, [saved]);
              },
            },
          )
        }
      />
      <EarlierPlaytimeSheet entry={entry} open={sheet === "earlier"} onOpenChange={(o) => setSheet(o ? "earlier" : null)} />
      <EditGameSheet entry={entry} open={sheet === "edit"} onOpenChange={(o) => setSheet(o ? "edit" : null)} />
      <DeleteSheet
        entry={entry}
        open={sheet === "delete"}
        onOpenChange={(o) => setSheet(o ? "delete" : null)}
        onDeleted={() => {
          toast({ text: `Deleted ${entry.game.title}` });
          void navigate({ to: "/library", replace: true });
        }}
      />
    </div>
  );
}

function Notes({ entry }: { entry: LibraryEntry }) {
  const patch = usePatchEntry(entry.id);
  const [text, setText] = useState(entry.notes ?? "");
  // Follow saved changes from elsewhere unless there are unsaved edits.
  const saved = entry.notes ?? "";
  const lastSaved = useRef(saved);
  useEffect(() => {
    const previous = lastSaved.current;
    lastSaved.current = saved;
    setText((t) => (t === previous ? saved : t));
  }, [saved]);
  const dirty = text !== saved;

  return (
    <section className="flex flex-col gap-3">
      <SectionHeader title="Notes" />
      <Textarea aria-label="Notes" value={text} onChange={(e) => setText(e.target.value)} maxLength={10_000} placeholder="Builds, thoughts, where you left off…" />
      {dirty && (
        <div className="flex gap-2">
          <Button size="sm" variant="primary" disabled={patch.isPending} onClick={() => patch.mutate({ notes: text.trim() ? text : null })}>
            Save notes
          </Button>
          <Button size="sm" onClick={() => setText(saved)}>Discard</Button>
        </div>
      )}
    </section>
  );
}

/** Add to Up next, or show its place there with a way to take it off. Not for games being played. */
function UpNextButton({ entry }: { entry: LibraryEntry }) {
  const toast = useToast();
  const onError = (err: Error) => toast({ text: `Couldn't update Up next: ${err.message}` });
  const add = useAddToUpNext();
  const remove = useRemoveFromUpNext();
  // Same rule as the server: playing, completed and dropped games don't go in the queue.
  if (entry.upNextPosition == null && (entry.status === "playing" || entry.status === "completed" || entry.status === "dropped")) return null;
  if (entry.upNextPosition != null) {
    return (
      <Button icon="close" disabled={remove.isPending} onClick={() => remove.mutate(entry.id, { onError })}>
        #{entry.upNextPosition} in Up next · Remove
      </Button>
    );
  }
  return (
    <Button icon="queue" disabled={add.isPending} onClick={() => add.mutate({ entryId: entry.id }, { onError })}>
      Add to Up next
    </Button>
  );
}

/** Total played; with earlier playtime, how it splits. */
function Played({ entry }: { entry: LibraryEntry }) {
  if (!entry.minutesPlayed) return "—";
  if (!entry.earlier) return formatMinutes(entry.minutesPlayed);
  const logged = loggedMinutes(entry);
  return (
    <>
      {formatMinutes(entry.minutesPlayed)}
      <span className="block truncate text-small font-normal text-muted">
        {formatMinutes(entry.earlier.minutes)} earlier{logged > 0 && ` + ${formatMinutes(logged)} logged`}
      </span>
    </>
  );
}

/** Finish date, and whether it's left out of the yearly finished total. */
function Finished({ entry }: { entry: LibraryEntry }) {
  return (
    <>
      {formatDate(entry.finishedOn)}
      {entry.status === "completed" && entry.finishedOn && !entry.finishCounts && (
        <span className="block truncate text-small font-normal text-muted">Not in yearly total</span>
      )}
    </>
  );
}

/** Sessions shown on the game page; the rest are on the Log page. */
const RECENT_SESSIONS = 10;

function PlayLog({ entry, onEarlier }: { entry: LibraryEntry; onEarlier: () => void }) {
  const { id, earlier } = entry;
  // One more than shown, to know whether older sessions exist.
  const sessions = useQuery(timelineQuery({ entryId: id, limit: RECENT_SESSIONS + 1 }));
  const shown = sessions.data?.slice(0, RECENT_SESSIONS);
  const actions = useAppActions();
  const navigate = useNavigate();
  const hasSessions = !!shown?.length;
  const seeAll = () => navigate({ to: "/log", search: { game: id } });
  // Only the latest sessions show: say so before "Before ZETA", so the history doesn't seem to start there.
  const more = (sessions.data?.length ?? 0) > RECENT_SESSIONS;
  return (
    <section className="flex flex-col gap-3">
      <SectionHeader title="Play log" action={hasSessions ? { label: "See all", onClick: seeAll } : undefined} />
      {sessions.isError ? (
        <Banner tone="warn" title="Couldn't load the play log">{sessions.error.message}</Banner>
      ) : hasSessions || earlier ? (
        <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-xl bg-surface px-4">
          {shown?.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                aria-label={`Edit session on ${formatDate(s.playedOn)}`}
                onClick={() => actions.logSession({ session: s })}
                className="flex min-h-14 w-full items-center gap-3 py-2 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{formatDate(s.playedOn)}{s.finished && " · Finished"}</span>
                  {s.note && <span className="block truncate text-small text-muted">{s.note}</span>}
                </span>
                {s.minutes != null && <span className="font-display text-heading font-extrabold tabular-nums">{formatMinutes(s.minutes)}</span>}
              </button>
            </li>
          ))}
          {more && earlier && (
            <li>
              <button type="button" onClick={seeAll} className="flex min-h-11 w-full items-center gap-1 py-2 text-left text-small font-semibold text-muted">
                Older sessions
                <Icon name="chevron-right" size={16} />
              </button>
            </li>
          )}
          {/* Where the history starts: earlier playtime, set apart from real sessions. */}
          {earlier && (
            <li className="-mx-4 border-dashed bg-[repeating-linear-gradient(135deg,transparent_0_8px,var(--color-line)_8px_9px)] px-4">
              <button
                type="button"
                aria-label="Edit earlier playtime"
                onClick={onEarlier}
                className="flex min-h-14 w-full items-center gap-3 py-2 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">Before ZETA</span>
                  <span className="block truncate text-small text-muted">Up to {formatDate(earlier.until)}{entry.startedOn && entry.startedOn <= earlier.until && ` · since ${formatDate(entry.startedOn)}`}</span>
                </span>
                <span className="font-display text-heading font-extrabold tabular-nums text-muted">{formatMinutes(earlier.minutes)}</span>
              </button>
            </li>
          )}
        </ul>
      ) : (
        <p className="rounded-xl bg-surface p-4 text-muted">{sessions.isPending ? "Loading…" : "No sessions logged yet."}</p>
      )}
      {!earlier && entry.status !== "wishlist" && !sessions.isPending && (
        <Button size="sm" variant="ghost" icon="plus" className="self-start" onClick={onEarlier}>
          Played before ZETA? Add earlier hours
        </Button>
      )}
    </section>
  );
}

function About({ entry }: { entry: LibraryEntry }) {
  const { game } = entry;
  if (!game.summary && !game.releaseYear && !game.genres.length) return null;
  return (
    <section className="flex flex-col gap-3">
      <SectionHeader title="About" />
      <div className="flex flex-col gap-3 rounded-xl bg-surface p-4">
        {game.summary && <p className="whitespace-pre-line">{game.summary}</p>}
        <p className="text-small text-muted">
          {[game.releaseYear, game.genres.join(", ")].filter(Boolean).join(" · ")}
          {game.source === "igdb" && " · Data from IGDB"}
        </p>
      </div>
    </section>
  );
}

const artNames = { cover: "cover", hero: "hero image" } as const;
const artAccept = "image/jpeg,image/png,image/webp,image/avif,image/gif";

/** Back to the top, where the hero and cover show the change. */
function scrollToTop() {
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
}

/** Upload, replace or remove my own cover or hero, with progress while it uploads. */
function ArtButtons({ entry, kind }: { entry: LibraryEntry; kind: ArtKind }) {
  const { upload, remove, progress } = useCustomArt(entry.id, kind);
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const name = artNames[kind];
  const Name = name[0]!.toUpperCase() + name.slice(1);
  const custom = kind === "cover" ? entry.game.customCover : entry.game.customHero;
  const hasArt = kind === "cover" ? entry.game.coverUrl : entry.game.heroUrl;
  const busy = upload.isPending || remove.isPending;
  const error = upload.error ?? remove.error;
  const done = (text: string) => () => {
    toast({ text });
    scrollToTop();
  };
  return (
    <div className="flex flex-wrap gap-2">
      <input
        ref={input}
        type="file"
        hidden
        accept={artAccept}
        aria-label={`${Name} file`}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            remove.reset();
            upload.mutate(file, { onSuccess: done(`${Name} updated`) });
          }
          e.target.value = "";
        }}
      />
      <Button icon="import" disabled={busy} onClick={() => input.current?.click()}>
        {hasArt ? `Change ${name}` : `Upload ${name}`}
      </Button>
      {custom && (
        <Button
          icon="close"
          disabled={busy}
          onClick={() => {
            upload.reset();
            remove.mutate(undefined, { onSuccess: done(`Custom ${name} removed`) });
          }}
        >
          Remove custom {name}
        </Button>
      )}
      {/* Announced once per phase; the bar carries the percentage. */}
      <span role="status" className="sr-only">
        {upload.isPending ? (progress < 1 ? `Uploading ${name}` : `Saving ${name}`) : ""}
      </span>
      {upload.isPending && (
        <div className="flex w-full flex-col gap-1.5">
          <span aria-hidden className="text-small text-muted">
            {progress < 1 ? `Uploading ${name}… ${Math.round(progress * 100)}%` : `Saving ${name}…`}
          </span>
          <ProgressBar value={progress * 100} label={`Uploading ${name}`} />
        </div>
      )}
      {error && <p role="alert" className="w-full text-small text-status-dropped">{error.message}</p>}
    </div>
  );
}

/** For IGDB games: download IGDB's cover and hero again, e.g. after an old upload replaced them. Uploads stay. */
function RestoreArtButton({ entry }: { entry: LibraryEntry }) {
  const restore = useRestoreArt(entry.id);
  const toast = useToast();
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        icon="refresh"
        disabled={restore.isPending}
        onClick={() =>
          restore.mutate(undefined, {
            onSuccess: () => {
              toast({ text: "IGDB art restored" });
              scrollToTop();
            },
          })
        }
      >
        {restore.isPending ? "Restoring IGDB art…" : "Restore IGDB art"}
      </Button>
      {restore.isError && <p role="alert" className="w-full text-small text-status-dropped">{restore.error.message}</p>}
    </div>
  );
}

function DeleteSheet({ entry, open, onOpenChange, onDeleted }: { entry: LibraryEntry; open: boolean; onOpenChange: (o: boolean) => void; onDeleted: () => void }) {
  const del = useDeleteEntry(entry.id);
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={`Delete ${entry.game.title}?`}
      description="Removes it from your library with its notes and play log. This can't be undone."
      footer={
        <div className="flex gap-2">
          <Button className="flex-1" onClick={() => onOpenChange(false)}>Keep it</Button>
          <Button variant="primary" className="flex-1" disabled={del.isPending} onClick={() => del.mutate(undefined, { onSuccess: onDeleted })}>
            Delete
          </Button>
        </div>
      }
    >
      {del.isError ? <Banner tone="warn" title="Couldn't delete">{del.error.message}</Banner> : <span />}
    </Sheet>
  );
}
