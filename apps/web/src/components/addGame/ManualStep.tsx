import { MAX_NAME_LENGTH, MAX_TITLE_LENGTH, type NewGame, normalizePlatform, parseYearInput } from "@zeta/shared";
import { Banner, TextInput } from "@zeta/ui";
import { useState } from "react";
import { imageAccept } from "../../lib/api.ts";
import { BAD_YEAR, Field, FieldError } from "../Field.tsx";
import { FileInput } from "../FileInput.tsx";
import { OwnedChips, useOwnedPlatforms } from "../Owned.tsx";
import { AddButtons, EarlierHoursField, StatusFields, StoreField, useAddDetails } from "./details.tsx";
import { AddError, useAddGame } from "./useAddGame.tsx";

export interface ManualStepProps {
  /** What was searched for, to start the title from. */
  startTitle?: string;
  onBack?: () => void;
  /** Why there is no search. */
  note?: string;
  onDone: () => void;
}

/** Add a game by hand, with an optional cover. */
export function ManualStep({ startTitle = "", onBack, note, onDone }: ManualStepProps) {
  const [title, setTitle] = useState(startTitle);
  const [year, setYear] = useState("");
  const [platform, setPlatform] = useState("");
  const [cover, setCover] = useState<File | null>(null);
  const owned = useOwnedPlatforms();
  // "Switch" is the Nintendo Switch chip.
  const picked = normalizePlatform(platform);
  const details = useAddDetails();
  const add = useAddGame();

  const { year: releaseYear, valid: yearValid } = parseYearInput(year);
  const valid = !!title.trim() && yearValid && details.valid;
  const submit = (force = false) => {
    if (!valid) return;
    const game: NewGame = {
      source: "manual",
      title: title.trim(),
      releaseYear,
      platform: platform.trim() || undefined,
      ...details.fields,
      force,
    };
    add.mutate({ game, cover }, { onSuccess: onDone });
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
          <TextInput value={platform} onChange={(e) => setPlatform(e.target.value)} maxLength={MAX_NAME_LENGTH} placeholder="Switch" />
        </Field>
      </div>
      {!yearValid && <FieldError>{BAD_YEAR}</FieldError>}
      <OwnedChips label="My platforms" values={owned} selected={[picked]} onToggle={(p) => setPlatform(p === picked ? "" : p)} />
      <StoreField details={details} />
      <StatusFields details={details} />
      <EarlierHoursField details={details} />
      <Field label="Cover (optional)">
        <FileInput accept={imageAccept} onPick={setCover} />
      </Field>
      <AddError error={add.error} onForce={() => submit(true)} onDone={onDone} />
      <AddButtons onBack={onBack} adding={add.isPending} disabled={!valid} />
    </form>
  );
}
