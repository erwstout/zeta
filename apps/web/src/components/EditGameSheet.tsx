import { type EntryPatch, type LibraryEntry, MAX_NAME_LENGTH, MAX_TITLE_LENGTH, parseYearInput } from "@zeta/shared";
import { Banner, Button, Sheet, TextInput } from "@zeta/ui";
import { useId, useState } from "react";
import { BAD_YEAR, Field, FieldError } from "./Field.tsx";
import { IgnoreInYearSwitch } from "./IgnoreInYearSwitch.tsx";
import { OwnedChips, OwnedList, useOwned } from "./Owned.tsx";
import { usePatchEntry } from "../lib/games.ts";

/** Edit my details. Title and year only for games added by hand. */
export function EditGameSheet({ entry, open, onOpenChange }: { entry: LibraryEntry; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Edit details">
      {/*
        Radix unmounts the content once closed, so each open starts from the saved values. Not keyed by
        updatedAt: a change from elsewhere would throw away what's being typed.
      */}
      <EditForm entry={entry} onDone={() => onOpenChange(false)} />
    </Sheet>
  );
}

function EditForm({ entry, onDone }: { entry: LibraryEntry; onDone: () => void }) {
  const manual = entry.game.source === "manual";
  const [title, setTitle] = useState(entry.game.title);
  const [year, setYear] = useState(entry.game.releaseYear ? String(entry.game.releaseYear) : "");
  const [platforms, setPlatforms] = useState(entry.platforms.join(", "));
  const [storefront, setStorefront] = useState(entry.storefront ?? "");
  const [startedOn, setStartedOn] = useState(entry.startedOn ?? "");
  const [finishedOn, setFinishedOn] = useState(entry.finishedOn ?? "");
  const [finishCounts, setFinishCounts] = useState(entry.finishCounts);
  const patch = usePatchEntry(entry.id);
  const owned = useOwned();
  const storeList = useId();
  const platformList = platforms
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const togglePlatform = (p: string) => setPlatforms((platformList.includes(p) ? platformList.filter((x) => x !== p) : [...platformList, p]).join(", "));

  const { year: releaseYear, valid: yearValid } = parseYearInput(year);
  const datesValid = !startedOn || !finishedOn || finishedOn >= startedOn;
  // Only a completed game with a finish date can be in a yearly total.
  const canCount = entry.status === "completed" && !!finishedOn;
  const valid = (!manual || title.trim()) && yearValid && datesValid;

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        const body: EntryPatch = {
          platforms: [...new Set(platformList)],
          storefront: storefront.trim() || null,
          startedOn: startedOn || null,
          finishedOn: finishedOn || null,
          ...(canCount && { finishCounts }),
          ...(manual && { title: title.trim(), releaseYear: releaseYear ?? null }),
        };
        patch.mutate(body, { onSuccess: onDone });
      }}
    >
      {manual && (
        <div className="grid grid-cols-[1fr_6rem] gap-3">
          <Field label="Title">
            <TextInput value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={MAX_TITLE_LENGTH} />
          </Field>
          <Field label="Year">
            <TextInput inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value)} aria-invalid={!yearValid} />
          </Field>
        </div>
      )}
      {!yearValid && <FieldError>{BAD_YEAR}</FieldError>}
      <Field label="Platforms (comma separated)">
        <TextInput value={platforms} onChange={(e) => setPlatforms(e.target.value)} placeholder="PC, Switch" />
      </Field>
      <OwnedChips label="My platforms" values={owned.platforms} selected={platformList} onToggle={togglePlatform} />
      <Field label="Store or format">
        <TextInput
          value={storefront}
          onChange={(e) => setStorefront(e.target.value)}
          maxLength={MAX_NAME_LENGTH}
          placeholder="Steam, Physical…"
          list={storeList}
        />
        <OwnedList id={storeList} values={owned.storefronts} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Started">
          <TextInput type="date" value={startedOn} onChange={(e) => setStartedOn(e.target.value)} />
        </Field>
        <Field label="Finished">
          <TextInput type="date" value={finishedOn} onChange={(e) => setFinishedOn(e.target.value)} aria-invalid={!datesValid} />
        </Field>
      </div>
      {canCount && <IgnoreInYearSwitch checked={!finishCounts} onChange={(ignore) => setFinishCounts(!ignore)} />}
      {!datesValid && <FieldError>Finish date is before the start date.</FieldError>}
      {patch.isError && (
        <Banner tone="warn" title="Couldn't save">
          {patch.error.message}
        </Banner>
      )}
      <Button type="submit" variant="primary" block disabled={!valid || patch.isPending}>
        {patch.isPending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}
