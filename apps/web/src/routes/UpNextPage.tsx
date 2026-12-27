import { PointerActivationConstraints } from "@dnd-kit/dom";
import { DragDropProvider, PointerSensor } from "@dnd-kit/react";
import { isSortable, useSortable } from "@dnd-kit/react/sortable";
import { useQuery } from "@tanstack/react-query";
import { errorMessage, leavesUpNext, type LibraryEntry, UP_NEXT_NUDGE } from "@zeta/shared";
import { Banner, Button, GameRow, QueueCard, SearchField, Sheet, useSettling, useToast } from "@zeta/ui";
import { useEffect, useRef, useState } from "react";
import { EmptyState } from "../components/EmptyState.tsx";
import { ErrorBanner } from "../components/ErrorBanner.tsx";
import { Page } from "../components/Page.tsx";
import { QueryView } from "../components/QueryView.tsx";
import { libraryQuery } from "../lib/api.ts";
import { byTitle, timeToBeatLabel, toSummary } from "../lib/games.ts";
import { useOpenGame } from "../lib/nav.ts";
import { fold } from "../lib/text.ts";
import { moveItem, useAddToUpNext, useRemoveFromUpNext, useReorderUpNext, useStartGame, useUndoRemove, useUpNext } from "../lib/upNext.ts";
import { useBusySet } from "../lib/useBusySet.ts";
import { useLateError } from "../lib/useLateError.ts";
import { useSaveError } from "../lib/useSaveError.ts";

const inIgnored = (target: EventTarget | null) => target instanceof Element && target.closest("[data-drag-ignore]") !== null;

/**
 * Drag a card anywhere but its buttons. The grip starts at once; elsewhere a
 * mouse drags after moving a little, and a finger after a long press so a
 * swipe still scrolls the page. No keyboard sensor: the arrows are the
 * keyboard way to reorder.
 */
const sensors = [
  PointerSensor.configure({
    activatorElements: (source) => [source.element],
    activationConstraints: (event, source) => {
      if (event.target instanceof Node && source.handle?.contains(event.target)) return undefined;
      if (event.pointerType === "touch") return [new PointerActivationConstraints.Delay({ value: 250, tolerance: 5 })];
      return [new PointerActivationConstraints.Distance({ value: 5 })];
    },
    preventActivation: (event) => inIgnored(event.target),
  }),
];

/** Up next: the short, ordered list of what to play next. */
export function UpNextPage() {
  const queue = useUpNext();
  const [picking, setPicking] = useState(false);

  return (
    <Page title="Up next">
      <QueryView query={queue} failed="Couldn't load Up next">
        {(entries) =>
          entries.length === 0 ? (
            <EmptyState icon="queue" title="Your queue is empty">
              <p>Line up what you'll play next, in order.</p>
              <Button variant="primary" icon="plus" className="mt-4" onClick={() => setPicking(true)}>
                Add from backlog
              </Button>
            </EmptyState>
          ) : (
            <>
              {entries.length > UP_NEXT_NUDGE && (
                <Banner title={`${entries.length} games in Up next`}>Short queues are easier to stick to. Try keeping it to about {UP_NEXT_NUDGE}.</Banner>
              )}
              <Queue entries={entries} />
              <Button icon="plus" className="self-start" onClick={() => setPicking(true)}>
                Add from backlog
              </Button>
            </>
          )
        }
      </QueryView>
      <BacklogPicker open={picking} onOpenChange={setPicking} />
    </Page>
  );
}

/** `idle`: cards also slide when the arrows, Start or Remove move them, not only while one is dragged. */
const transition = { duration: 260, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", idle: true };

const shrank = (before: number, after: number) => after < before;

function Queue({ entries }: { entries: LibraryEntry[] }) {
  const open = useOpenGame();
  const toast = useToast();
  const onError = useLateError("Couldn't update Up next");
  const reorder = useReorderUpNext(onError);
  const remove = useRemoveFromUpNext(onError);
  const undo = useUndoRemove();
  const start = useStartGame(onError);
  const ids = entries.map((e) => e.id);
  const error = useSaveError(reorder, remove, start);
  // When a game leaves, the ones below move up, and their buttons land under my thumb.
  const settling = useSettling(ids.length, shrank);
  const leaving = remove.isPending || start.isPending;
  /** Fades while the server takes it off. Back in full if that fails. */
  const leavingId = remove.isPending ? remove.variables : start.isPending ? start.variables : undefined;
  /** For screen readers: where the game went. */
  const [moved, setMoved] = useState("");

  const move = (from: number, to: number) => {
    const entry = entries[from];
    if (!entry || from === to || to < 0 || to >= ids.length) return;
    reorder.mutate(moveItem(ids, from, to));
    setMoved(`${entry.game.title} is now number ${to + 1} of ${ids.length}`);
  };

  // These await instead of using mutate()'s callbacks: when the last game leaves, so does this list, and they'd be skipped.
  const startGame = async (entry: LibraryEntry) => {
    if (settling()) return;
    try {
      await start.mutateAsync(entry.id);
    } catch {
      return; // Shown above the list.
    }
    toast({ text: `Now playing ${entry.game.title}` });
  };

  const undoRemove = async (entryId: number) => {
    try {
      await undo.mutateAsync({ entryId, order: ids });
    } catch (err) {
      toast({ text: `Couldn't undo: ${errorMessage(err)}` });
    }
  };

  const removeGame = async (entry: LibraryEntry) => {
    if (settling()) return;
    try {
      await remove.mutateAsync(entry.id);
    } catch {
      return; // Shown above the list.
    }
    toast({ text: `Took ${entry.game.title} off Up next`, action: { label: "Undo", onClick: () => void undoRemove(entry.id) } });
  };

  return (
    <DragDropProvider
      sensors={sensors}
      onDragEnd={({ operation, canceled }) => {
        if (!canceled && isSortable(operation.source)) move(operation.source.initialIndex, operation.source.index);
      }}
    >
      <ErrorBanner title="Couldn't update Up next" error={error} />
      <ol aria-label="Up next" className="flex flex-col gap-2">
        {entries.map((entry, index) => (
          <SortableCard
            key={entry.id}
            entry={entry}
            index={index}
            total={entries.length}
            onMove={(dir) => move(index, dir === "up" ? index - 1 : index + 1)}
            onOpen={() => open(entry.id)}
            busy={leaving}
            leaving={entry.id === leavingId}
            onStart={() => void startGame(entry)}
            onRemove={() => void removeGame(entry)}
          />
        ))}
      </ol>
      <p role="status" className="sr-only">
        {moved}
      </p>
    </DragDropProvider>
  );
}

function SortableCard({
  entry,
  index,
  total,
  busy,
  leaving,
  onMove,
  onOpen,
  onStart,
  onRemove,
}: {
  entry: LibraryEntry;
  index: number;
  total: number;
  busy: boolean;
  leaving: boolean;
  onMove: (dir: "up" | "down") => void;
  onOpen: () => void;
  onStart: () => void;
  onRemove: () => void;
}) {
  const { ref, handleRef, isDragSource } = useSortable({ id: entry.id, index, transition });
  const game = toSummary(entry);
  const meta = [timeToBeatLabel(entry), entry.platforms.join(", ")].filter(Boolean).join(" · ");
  return (
    <li ref={ref} className={leaving ? "opacity-0 transition-opacity duration-200" : "transition-opacity duration-200"}>
      <QueueCard
        game={game}
        position={index + 1}
        total={total}
        busy={busy}
        meta={meta || undefined}
        handleRef={handleRef}
        dragging={isDragSource}
        onMove={(_, dir) => onMove(dir)}
        onOpen={onOpen}
        onStart={onStart}
        onRemove={onRemove}
      />
    </li>
  );
}

/** Games that can be queued: not playing, finished or dropped, and not already in Up next. */
const canQueue = (e: LibraryEntry) => !leavesUpNext(e.status) && e.upNextPosition == null;

function BacklogPicker({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const library = useQuery(libraryQuery());
  const add = useAddToUpNext();
  const toast = useToast();
  /** The sheet is on screen now, whatever it was when I tapped. */
  const showing = useRef(open);
  useEffect(() => {
    showing.current = open;
    return () => {
      showing.current = false;
    };
  }, [open]);
  const [q, setQ] = useState("");
  const [added, setAdded] = useState<number[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, mark] = useBusySet<number>();
  const needle = fold(q.trim());
  const choices = (library.data ?? [])
    .filter((e) => canQueue(e) || busy.has(e.id) || added.includes(e.id))
    .filter((e) => !needle || fold(e.game.title).includes(needle))
    .sort(byTitle);

  // Not mutate() callbacks: those only run for the latest tap, and I can tap several in a row.
  const queue = async (e: LibraryEntry) => {
    if (busy.has(e.id) || added.includes(e.id)) return;
    mark(e.id, true);
    try {
      await add.mutateAsync({ entryId: e.id });
      if (showing.current) setAdded((a) => [...a, e.id]);
      setFailed(null);
    } catch (err) {
      const why = `${e.game.title}: ${errorMessage(err)}`;
      if (showing.current) setFailed(why);
      else toast({ text: `Couldn't add ${why}` });
    } finally {
      mark(e.id, false);
    }
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) {
          setQ("");
          setAdded([]);
          setFailed(null);
        }
      }}
      title="Add to Up next"
      description="Backlog, paused and wishlist games. Tap to add to the end."
    >
      <div className="flex flex-col gap-3">
        <SearchField value={q} onChange={setQ} placeholder="Search your backlog" aria-label="Search your backlog" />
        {failed && (
          <Banner tone="warn" title="Couldn't add">
            {failed}
          </Banner>
        )}
        {choices.length === 0 ? (
          <p className="py-6 text-center text-muted">{needle ? "No matches." : "Nothing left to add. New games land in your backlog."}</p>
        ) : (
          <ul className="flex flex-col">
            {choices.map((e) => {
              const isAdded = added.includes(e.id);
              return (
                <li key={e.id}>
                  <GameRow
                    game={toSummary(e)}
                    variant="picker"
                    subtitle={timeToBeatLabel(e) ?? undefined}
                    pressed={isAdded}
                    trailing={<span className="text-small font-semibold text-muted">{isAdded ? "Added" : "Add"}</span>}
                    onPress={() => void queue(e)}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Sheet>
  );
}
