import { PointerActivationConstraints } from "@dnd-kit/dom";
import { DragDropProvider, PointerSensor } from "@dnd-kit/react";
import { isSortable, useSortable } from "@dnd-kit/react/sortable";
import { useQuery } from "@tanstack/react-query";
import { leavesUpNext, type LibraryEntry, UP_NEXT_NUDGE } from "@zeta/shared";
import { Banner, Button, GameRow, QueueCard, SearchField, Sheet, useToast } from "@zeta/ui";
import { useState } from "react";
import { EmptyState } from "../components/EmptyState.tsx";
import { Page } from "../components/Page.tsx";
import { QueryView } from "../components/QueryView.tsx";
import { libraryQuery } from "../lib/api.ts";
import { timeToBeatLabel, toSummary } from "../lib/games.ts";
import { useOpenGame } from "../lib/nav.ts";
import { moveItem, useAddToUpNext, useRemoveFromUpNext, useReorderUpNext, useStartGame, useUpNext } from "../lib/upNext.ts";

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
              <Button variant="primary" icon="plus" className="mt-4" onClick={() => setPicking(true)}>Add from backlog</Button>
            </EmptyState>
          ) : (
            <>
              {entries.length > UP_NEXT_NUDGE && (
                <Banner title={`${entries.length} games in Up next`}>
                  Short queues are easier to stick to. Try keeping it to about {UP_NEXT_NUDGE}.
                </Banner>
              )}
              <Queue entries={entries} />
              <Button icon="plus" className="self-start" onClick={() => setPicking(true)}>Add from backlog</Button>
            </>
          )
        }
      </QueryView>
      <BacklogPicker open={picking} onOpenChange={setPicking} />
    </Page>
  );
}

function Queue({ entries }: { entries: LibraryEntry[] }) {
  const open = useOpenGame();
  const toast = useToast();
  const reorder = useReorderUpNext();
  const remove = useRemoveFromUpNext();
  const start = useStartGame();
  const ids = entries.map((e) => e.id);
  const error = reorder.error ?? remove.error ?? start.error;

  const move = (from: number, to: number) => {
    if (from !== to && to >= 0 && to < ids.length) reorder.mutate(moveItem(ids, from, to));
  };

  return (
    <DragDropProvider
      sensors={sensors}
      onDragEnd={({ operation, canceled }) => {
        if (!canceled && isSortable(operation.source)) move(operation.source.initialIndex, operation.source.index);
      }}
    >
      {error && <Banner tone="warn" title="Couldn't update Up next">{error.message}</Banner>}
      <ol aria-label="Up next" className="flex flex-col gap-2">
        {entries.map((entry, index) => (
          <SortableCard
            key={entry.id}
            entry={entry}
            index={index}
            total={entries.length}
            onMove={(dir) => move(index, dir === "up" ? index - 1 : index + 1)}
            onOpen={() => open(entry.id)}
            onStart={() =>
              start.mutate(entry.id, { onSuccess: () => toast({ text: `Now playing ${entry.game.title}` }) })
            }
            onRemove={() => remove.mutate(entry.id)}
          />
        ))}
      </ol>
    </DragDropProvider>
  );
}

function SortableCard({
  entry, index, total, onMove, onOpen, onStart, onRemove,
}: {
  entry: LibraryEntry;
  index: number;
  total: number;
  onMove: (dir: "up" | "down") => void;
  onOpen: () => void;
  onStart: () => void;
  onRemove: () => void;
}) {
  const { ref, handleRef, isDragSource } = useSortable({ id: entry.id, index });
  const game = toSummary(entry);
  const meta = [timeToBeatLabel(entry), entry.platforms.join(", ")].filter(Boolean).join(" · ");
  return (
    <li ref={ref}>
      <QueueCard
        game={game}
        position={index + 1}
        total={total}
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
  const [q, setQ] = useState("");
  const [added, setAdded] = useState<number[]>([]);
  const needle = q.trim().toLowerCase();
  const choices = (library.data ?? [])
    .filter((e) => canQueue(e) || added.includes(e.id))
    .filter((e) => !needle || e.game.title.toLowerCase().includes(needle))
    .sort((a, b) => a.game.title.localeCompare(b.game.title));

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) {
          setQ("");
          setAdded([]);
        }
      }}
      title="Add to Up next"
      description="Backlog, paused and wishlist games. Tap to add to the end."
    >
      <div className="flex flex-col gap-3">
        <SearchField value={q} onChange={setQ} placeholder="Search your backlog" aria-label="Search your backlog" />
        {add.isError && <Banner tone="warn" title="Couldn't add">{add.error.message}</Banner>}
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
                    onPress={() => {
                      if (isAdded) return;
                      add.mutate({ entryId: e.id }, { onSuccess: () => setAdded((a) => [...a, e.id]) });
                    }}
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
