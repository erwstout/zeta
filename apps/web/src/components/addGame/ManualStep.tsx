import { MAX_NAME_LENGTH, MAX_TITLE_LENGTH, parseYearInput } from "@zeta/shared";
import { Banner, TextInput } from "@zeta/ui";
import { useId, useState } from "react";
import { imageAccept } from "../../lib/api.ts";
import { Field } from "../Field.tsx";
import { OwnedList, useOwned } from "../Owned.tsx";
import { AddButtons, EarlierHoursField, StatusFields, StoreField, useAddDetails } from "./details.tsx";
import { AddError, useAddGame } from "./useAddGame.tsx";

/** Add a game by hand, with an optional cover. `note` says why there is no search. */
export function ManualStep({ onBack, note, onDone }: { onBack?: () => void; note?: string; onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [year, setYear] = useState("");
  const [platform, setPlatform] = useState("");
  const [cover, setCover] = useState<File | null>(null);
  const owned = useOwned().platforms;
  const platformList = useId();
  const details = useAddDetails();
  const add = useAddGame(onDone);

  const { year: releaseYear, valid: yearValid } = parseYearInput(year);
  const valid = !!title.trim() && yearValid && details.valid;
  const submit = (force = false) => {
    if (!valid) return;
    add.mutate({
      game: { source: "manual", title: title.trim(), releaseYear, platform: platform.trim() || undefined, ...details.fields, force },
      cover,
    });
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {note && <Banner>{note}</Banner>}
      <Field label="Title">
        <TextInput value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={MAX_TITLE_LENGTH} autoFocus />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Year">
          <TextInput inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value)} aria-invalid={!yearValid} placeholder="2024" />
        </Field>
        <Field label="Platform">
          <TextInput value={platform} onChange={(e) => setPlatform(e.target.value)} maxLength={MAX_NAME_LENGTH} placeholder="Switch" list={platformList} />
          <OwnedList id={platformList} values={owned} />
        </Field>
      </div>
      <StoreField details={details} />
      <StatusFields details={details} />
      <EarlierHoursField details={details} />
      <Field label="Cover (optional)">
        <input
          type="file"
          accept={imageAccept}
          onChange={(e) => setCover(e.target.files?.[0] ?? null)}
          className="text-small text-muted file:mr-3 file:min-h-11 file:rounded-full file:border-0 file:bg-fg/12 file:px-4 file:font-bold file:text-fg"
        />
      </Field>
      <AddError error={add.error} onForce={() => submit(true)} onDone={onDone} />
      <AddButtons onBack={onBack} adding={add.isPending} disabled={!valid} />
    </form>
  );
}
