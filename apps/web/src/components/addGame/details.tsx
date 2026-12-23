import { type GameStatus, MAX_EARLIER_MINUTES, MAX_NAME_LENGTH } from "@zeta/shared";
import { Button, ChipGroup, parseHours, statusOptions, TextInput } from "@zeta/ui";
import { useId, useState } from "react";
import { BAD_HOURS, Field, FieldError } from "../Field.tsx";
import { IgnoreInYearSwitch } from "../IgnoreInYearSwitch.tsx";
import { OwnedList, useOwned } from "../Owned.tsx";

/** Hours typed when adding; a wishlist game has none. Empty is fine. */
function parseEarlier(text: string, status: GameStatus): { minutes: number | undefined; valid: boolean } {
  if (status === "wishlist" || text.trim() === "") return { minutes: undefined, valid: true };
  const minutes = parseHours(text);
  return minutes !== null && minutes <= MAX_EARLIER_MINUTES ? { minutes, valid: true } : { minutes: undefined, valid: false };
}

/** What both ways of adding a game ask: status, store, and hours already played. */
export function useAddDetails() {
  const [status, setStatus] = useState<GameStatus>("backlog");
  const [ignoreInYear, setIgnoreInYear] = useState(false);
  const [storefront, setStorefront] = useState("");
  const [hours, setHours] = useState("");
  const earlier = parseEarlier(hours, status);
  return {
    status,
    setStatus,
    ignoreInYear,
    setIgnoreInYear,
    storefront,
    setStorefront,
    hours,
    setHours,
    valid: earlier.valid,
    /** Their part of the request. */
    fields: {
      status,
      storefront: storefront.trim() || undefined,
      earlierMinutes: earlier.minutes,
      // Only applies to a game added as completed.
      ...(status === "completed" && ignoreInYear && { finishCounts: false }),
    },
  };
}

type Details = { details: ReturnType<typeof useAddDetails> };

export function StatusFields({ details: d }: Details) {
  return (
    <>
      <Field label="Status" group>
        <ChipGroup wrap aria-label="Status" value={d.status} onChange={d.setStatus} options={statusOptions} />
      </Field>
      {d.status === "completed" && <IgnoreInYearSwitch checked={d.ignoreInYear} onChange={d.setIgnoreInYear} />}
    </>
  );
}

/** Store or format, with my storefronts (Settings) as suggestions. */
export function StoreField({ details: d }: Details) {
  const list = useId();
  const { storefronts } = useOwned();
  return (
    <Field label="Store or format (optional)">
      <TextInput
        value={d.storefront}
        onChange={(e) => d.setStorefront(e.target.value)}
        maxLength={MAX_NAME_LENGTH}
        placeholder="Steam, Physical…"
        list={list}
      />
      <OwnedList id={list} values={storefronts} />
    </Field>
  );
}

/** "Already played some?": saved as earlier playtime, not a session. Hidden for the wishlist. */
export function EarlierHoursField({ details: d }: Details) {
  if (d.status === "wishlist") return null;
  return (
    <>
      <Field label="Already played some? (optional)">
        <TextInput inputMode="decimal" value={d.hours} onChange={(e) => d.setHours(e.target.value)} aria-invalid={!d.valid} placeholder="Hours, e.g. 108" />
        <span className="text-small text-muted">Saved as earlier playtime, not a session.</span>
      </Field>
      {!d.valid && <FieldError>{BAD_HOURS}</FieldError>}
    </>
  );
}

/** Back, and the button that adds the game. */
export function AddButtons({ onBack, adding, disabled }: { onBack?: () => void; adding: boolean; disabled: boolean }) {
  return (
    <div className="flex gap-2">
      {onBack && <Button onClick={onBack}>Back</Button>}
      <Button type="submit" variant="primary" className="flex-1" disabled={disabled || adding}>
        {adding ? "Adding…" : "Add to library"}
      </Button>
    </div>
  );
}
