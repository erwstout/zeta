import { useQuery } from "@tanstack/react-query";
import type { LibraryEntry } from "@zeta/shared";
import { Art, Banner, Button, Checkbox, Sheet, useToast } from "@zeta/ui";
import { memo, useCallback, useState } from "react";
import { libraryQuery } from "../lib/api.ts";
import { formatDate, plural } from "../lib/format.ts";
import { byTitle, completedIn, toSummary, useFinishCounts } from "../lib/games.ts";

const NONE: LibraryEntry[] = [];

/**
 * Every game completed in a year, to leave many out of its total at once: the
 * ones finished long ago but marked completed now. Mount it to open it, so each
 * open starts from what's saved.
 */
export function ManageFinishedSheet({ year, onClose }: { year: number; onClose: () => void }) {
  const { data = NONE } = useQuery(libraryQuery());
  const toast = useToast();
  const save = useFinishCounts();
  const [open, setOpen] = useState(true);
  /** What I ticked or unticked: entry id → left out. */
  const [picks, setPicks] = useState<ReadonlyMap<number, boolean>>(new Map());

  // Latest finish first, like the shelf. Games marked on the same day go A–Z, to find one in a long list.
  const games = data.filter((e) => completedIn(e, year)).sort((a, b) => (b.finishedOn ?? "").localeCompare(a.finishedOn ?? "") || byTitle(a, b));
  const excluded = (e: LibraryEntry) => picks.get(e.id) ?? !e.finishCounts;
  const out = games.filter(excluded).length;
  const allOut = out === games.length;
  const changed = games.filter((e) => excluded(e) === e.finishCounts);

  const onChange = useCallback((id: number, left: boolean) => setPicks((prev) => new Map(prev).set(id, left)), []);

  const submit = () => {
    const ids = (left: boolean) => changed.filter((e) => excluded(e) === left).map((e) => e.id);
    save.mutate(
      { include: ids(false), exclude: ids(true) },
      {
        onSuccess: () => {
          toast({ text: `${plural(games.length - out, "game counts", "games count")} in ${year}` });
          setOpen(false);
        },
      },
    );
  };

  return (
    <Sheet
      open={open}
      onOpenChange={setOpen}
      onClosed={onClose}
      title={`Exclude from ${year}`}
      description={`Ticked games stay completed, but don't count as finished in ${year}.`}
      footer={
        <div className="flex flex-col gap-3">
          {save.isError && (
            <Banner tone="warn" title="Couldn't save">
              {save.error.message}
            </Banner>
          )}
          <p aria-live="polite" className="text-small text-muted">
            {out} excluded, {games.length - out} count
          </p>
          <Button variant="primary" block disabled={!changed.length || save.isPending} onClick={submit}>
            {save.isPending ? "Saving…" : "Save"}
          </Button>
        </div>
      }
    >
      <div className="flex justify-end">
        <Button size="sm" disabled={save.isPending} onClick={() => setPicks(new Map(games.map((e) => [e.id, !allOut])))}>
          {allOut ? "Clear all" : "Select all"}
        </Button>
      </div>
      <ul className="mt-2 flex flex-col divide-y divide-line">
        {games.map((e) => (
          <Row key={e.id} entry={e} excluded={excluded(e)} disabled={save.isPending} onChange={onChange} />
        ))}
      </ul>
    </Sheet>
  );
}

/** Memoized: a year can hold hundreds of games after an import. */
const Row = memo(function Row({
  entry,
  excluded,
  disabled,
  onChange,
}: {
  entry: LibraryEntry;
  excluded: boolean;
  disabled: boolean;
  onChange: (id: number, excluded: boolean) => void;
}) {
  const game = toSummary(entry);
  return (
    <li>
      {/* biome-ignore lint/a11y/noLabelWithoutControl: the Checkbox inside is the control */}
      <label className="flex min-h-touch cursor-pointer items-center gap-3 py-2">
        <Checkbox checked={excluded} disabled={disabled} onCheckedChange={(v) => onChange(entry.id, v === true)} />
        <Art src={game.coverUrl} title={game.title} seed={game.artSeed} shape="square" width={40} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{game.title}</span>
          <span className="block text-small text-muted">{formatDate(entry.finishedOn)}</span>
        </span>
      </label>
    </li>
  );
});
