import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { errorMessage, type GameSearchResult, type GameStatus, MAX_EARLIER_MINUTES, type NewGame, parseYearInput } from "@zeta/shared";
import {
  Banner, Button, ChipGroup, GameRow, SearchField, Select, Sheet, statusOptions, TextInput, useToast,
} from "@zeta/ui";
import { type FormEvent, type ReactNode, useEffect, useId, useState } from "react";
import { Field } from "./Field.tsx";
import { IgnoreInYearSwitch } from "./IgnoreInYearSwitch.tsx";
import { OwnedList, useOwned } from "./Owned.tsx";
import { api, ApiError, invalidateLibrary, keys, lookupsQuery, read, searchQuery, uploadArt } from "../lib/api.ts";
import { igdbArtSeed } from "../lib/games.ts";

type Step = { kind: "search" } | { kind: "manual" } | { kind: "confirm"; hit: GameSearchResult };

/**
 * Add a game: search IGDB (through the server) when lookups are on, or add
 * by hand with an optional cover. Manual add always works, even offline.
 */
export function AddGameSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const lookups = useQuery({ ...lookupsQuery(), enabled: open });
  const available = lookups.data?.available ?? false;
  const [step, setStep] = useState<Step>({ kind: "search" });

  // Start over each time the sheet opens.
  useEffect(() => {
    if (open) setStep({ kind: "search" });
  }, [open]);

  const close = () => onOpenChange(false);
  const current: Step = step.kind === "search" && lookups.isSuccess && !available ? { kind: "manual" } : step;

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={current.kind === "manual" ? "Add game by hand" : "Add game"}>
      {lookups.isPending && open ? (
        <p className="text-muted">Loading…</p>
      ) : current.kind === "search" ? (
        <SearchStep onPick={(hit) => setStep({ kind: "confirm", hit })} onManual={() => setStep({ kind: "manual" })} onClose={close} />
      ) : current.kind === "confirm" ? (
        <ConfirmStep hit={current.hit} onBack={() => setStep({ kind: "search" })} onDone={close} />
      ) : (
        <ManualStep
          onBack={available ? () => setStep({ kind: "search" }) : undefined}
          note={
            !available &&
            (lookups.data?.configured
              ? "Game lookups are off, so search is unavailable."
              : "Add an IGDB key in Settings to search for games.")
          }
          onDone={close}
        />
      )}
    </Sheet>
  );
}

function useDebounced<T>(value: T, ms = 300) {
  const [out, setOut] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setOut(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return out;
}

function SearchStep({ onPick, onManual, onClose }: { onPick: (hit: GameSearchResult) => void; onManual: () => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const query = useDebounced(q.trim());
  const search = useQuery(searchQuery(query));
  const navigate = useNavigate();

  return (
    <div className="flex flex-col gap-4">
      <SearchField value={q} onChange={setQ} placeholder="Search IGDB" autoFocus />
      {search.isError ? (
        <Banner tone="warn" title="Search failed">{search.error.message}</Banner>
      ) : query.length < 2 ? (
        <p className="text-small text-muted">Type at least two letters.</p>
      ) : search.isPending ? (
        <p className="text-small text-muted" aria-live="polite">Searching…</p>
      ) : search.data.length === 0 ? (
        <p className="text-small text-muted" aria-live="polite">No games found.</p>
      ) : (
        <ul aria-label="Search results" className="flex flex-col divide-y divide-line">
          {search.data.map((hit) => (
            <li key={hit.igdbId}>
              <GameRow
                variant="picker"
                game={{ id: String(hit.igdbId), title: hit.title, status: "backlog", coverUrl: hit.coverUrl, artSeed: igdbArtSeed(hit.igdbId) }}
                subtitle={[hit.releaseYear, hit.platforms.slice(0, 4).join(", ")].filter(Boolean).join(" · ")}
                trailing={hit.inLibrary ? <span className="text-small font-semibold text-muted">In library</span> : undefined}
                onPress={() => {
                  if (hit.inLibrary) {
                    onClose();
                    void navigate({ to: "/library/$entryId", params: { entryId: String(hit.inLibrary) } });
                  } else onPick(hit);
                }}
              />
            </li>
          ))}
        </ul>
      )}
      <Button variant="dashed" icon="edit" onClick={onManual}>Can't find it? Add by hand</Button>
    </div>
  );
}

function StatusChips({ value, onChange }: { value: GameStatus; onChange: (s: GameStatus) => void }) {
  return (
    <Field label="Status" group>
      <ChipGroup wrap aria-label="Status" value={value} onChange={onChange} options={statusOptions} />
    </Field>
  );
}

/** The switch only applies to a game added as completed. */
const finishFields = (status: GameStatus, ignore: boolean) => (status === "completed" && ignore ? { finishCounts: false } : {});

/** Adds a game, handling the duplicate warning. */
function useAddGame(onDone: () => void) {
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: async ({ game, cover }: { game: NewGame; cover?: File | null }) => {
      let entry = await read(api.library.$post({ json: game }));
      if (cover) {
        try {
          entry = await uploadArt(entry.id, "cover", cover);
        } catch (err) {
          toast({ text: `Added, but the cover failed: ${errorMessage(err)}` });
        }
      }
      return entry;
    },
    onSuccess: (entry) => {
      qc.setQueryData(keys.entry(entry.id), entry);
      void invalidateLibrary(qc);
      void qc.invalidateQueries({ queryKey: ["lookups", "search"] });
      toast({
        text: `Added ${entry.game.title}`,
        action: { label: "View", onClick: () => void navigate({ to: "/library/$entryId", params: { entryId: String(entry.id) } }) },
      });
      onDone();
    },
  });
}

function DuplicateWarning({ error, onForce, onDone }: { error: unknown; onForce: () => void; onDone: () => void }) {
  const navigate = useNavigate();
  if (!(error instanceof ApiError)) return error ? <Banner tone="warn" title="Couldn't add the game">{errorMessage(error)}</Banner> : null;
  const dup = error.body.duplicate;
  if (!dup) return <Banner tone="warn" title="Couldn't add the game">{error.message}</Banner>;
  return (
    <Banner tone="warn" title="Possible duplicate">
      <span className="block">{error.message}.</span>
      <span className="mt-3 flex gap-2">
        <Button
          size="sm"
          onClick={() => {
            onDone();
            void navigate({ to: "/library/$entryId", params: { entryId: String(dup.id) } });
          }}
        >
          View it
        </Button>
        {!error.body.exact && <Button size="sm" onClick={onForce}>Add anyway</Button>}
      </span>
    </Banner>
  );
}

function ConfirmStep({ hit, onBack, onDone }: { hit: GameSearchResult; onBack: () => void; onDone: () => void }) {
  const [status, setStatus] = useState<GameStatus>("backlog");
  const ownedAll = useOwned();
  const owned = ownedAll.platforms;
  const [storefront, setStorefront] = useState("");
  const storeList = useId();
  // Platforms I own first; preselect when only one fits.
  const platforms = [...hit.platforms.filter((p) => owned.includes(p)), ...hit.platforms.filter((p) => !owned.includes(p))];
  const mine = hit.platforms.filter((p) => owned.includes(p));
  const [platform, setPlatform] = useState(hit.platforms.length === 1 ? hit.platforms[0]! : mine.length === 1 ? mine[0]! : "");
  const [hours, setHours] = useState("");
  const [ignoreInYear, setIgnoreInYear] = useState(false);
  const earlier = parseEarlierHours(hours, status);
  const add = useAddGame(onDone);
  const submit = (force = false) => {
    if (!earlier.valid) return;
    add.mutate({
      game: { source: "igdb", igdbId: hit.igdbId, status, platform: platform || undefined, storefront: storefront.trim() || undefined, earlierMinutes: earlier.minutes, ...finishFields(status, ignoreInYear), force },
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
      <GameRow
        variant="picker"
        game={{ id: String(hit.igdbId), title: hit.title, status, coverUrl: hit.coverUrl, artSeed: igdbArtSeed(hit.igdbId) }}
        subtitle={hit.releaseYear ?? undefined}
      />
      <StatusChips value={status} onChange={setStatus} />
      {status === "completed" && <IgnoreInYearSwitch checked={ignoreInYear} onChange={setIgnoreInYear} />}
      {hit.platforms.length > 0 && (
        <Field label="Platform" group>
          <Select aria-label="Platform" placeholder="Pick a platform" value={platform || undefined} onValueChange={setPlatform} options={platforms.map((p) => ({ value: p, label: p }))} />
        </Field>
      )}
      <StoreField value={storefront} onChange={setStorefront} listId={storeList} options={ownedAll.storefronts} />
      <EarlierHoursField value={hours} onChange={setHours} status={status} valid={earlier.valid} />
      <DuplicateWarning error={add.error} onForce={() => submit(true)} onDone={onDone} />
      <div className="flex gap-2">
        <Button type="button" onClick={onBack}>Back</Button>
        <Button type="submit" variant="primary" className="flex-1" disabled={add.isPending || !earlier.valid}>
          {add.isPending ? "Adding…" : "Add to library"}
        </Button>
      </div>
    </form>
  );
}

function ManualStep({ onBack, note, onDone }: { onBack?: () => void; note?: ReactNode; onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [year, setYear] = useState("");
  const [platform, setPlatform] = useState("");
  const [status, setStatus] = useState<GameStatus>("backlog");
  const ownedAll = useOwned();
  const owned = ownedAll.platforms;
  const platformList = useId();
  const [storefront, setStorefront] = useState("");
  const storeList = useId();
  const [cover, setCover] = useState<File | null>(null);
  const [hours, setHours] = useState("");
  const [ignoreInYear, setIgnoreInYear] = useState(false);
  const earlier = parseEarlierHours(hours, status);
  const add = useAddGame(onDone);

  const { year: releaseYear, valid: yearValid } = parseYearInput(year);
  const submit = (e?: FormEvent, force = false) => {
    e?.preventDefault();
    if (!title.trim() || !yearValid || !earlier.valid) return;
    add.mutate({
      game: {
        source: "manual",
        title: title.trim(),
        releaseYear,
        platform: platform.trim() || undefined,
        storefront: storefront.trim() || undefined,
        status,
        earlierMinutes: earlier.minutes,
        ...finishFields(status, ignoreInYear),
        force,
      },
      cover,
    });
  };

  return (
    <form className="flex flex-col gap-4" onSubmit={submit}>
      {note && <Banner>{note}</Banner>}
      <Field label="Title">
        <TextInput value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} autoFocus />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Year">
          <TextInput inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value)} aria-invalid={!yearValid} placeholder="2024" />
        </Field>
        <Field label="Platform">
          <TextInput value={platform} onChange={(e) => setPlatform(e.target.value)} maxLength={60} placeholder="Switch" list={platformList} />
          <OwnedList id={platformList} values={owned} />
        </Field>
      </div>
      <StoreField value={storefront} onChange={setStorefront} listId={storeList} options={ownedAll.storefronts} />
      <StatusChips value={status} onChange={setStatus} />
      {status === "completed" && <IgnoreInYearSwitch checked={ignoreInYear} onChange={setIgnoreInYear} />}
      <EarlierHoursField value={hours} onChange={setHours} status={status} valid={earlier.valid} />
      <Field label="Cover (optional)">
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
          onChange={(e) => setCover(e.target.files?.[0] ?? null)}
          className="text-small text-muted file:mr-3 file:min-h-11 file:rounded-full file:border-0 file:bg-fg/12 file:px-4 file:font-bold file:text-fg"
        />
      </Field>
      <DuplicateWarning error={add.error} onForce={() => submit(undefined, true)} onDone={onDone} />
      <div className="flex gap-2">
        {onBack && <Button type="button" onClick={onBack}>Back</Button>}
        <Button type="submit" variant="primary" className="flex-1" disabled={!title.trim() || !yearValid || !earlier.valid || add.isPending}>
          {add.isPending ? "Adding…" : "Add to library"}
        </Button>
      </div>
    </form>
  );
}

/** Store or format, with my storefronts (Settings) as suggestions. */
/** Hours typed when adding; a wishlist game has none. Empty is fine. */
function parseEarlierHours(text: string, status: GameStatus): { minutes: number | undefined; valid: boolean } {
  if (status === "wishlist" || text.trim() === "") return { minutes: undefined, valid: true };
  const minutes = Math.round(Number(text.replace(",", ".")) * 60);
  return Number.isFinite(minutes) && minutes >= 1 && minutes <= MAX_EARLIER_MINUTES ? { minutes, valid: true } : { minutes: undefined, valid: false };
}

/** "Already played some?": saved as earlier playtime, not a session. Hidden for the wishlist. */
function EarlierHoursField({ value, onChange, status, valid }: { value: string; onChange: (v: string) => void; status: GameStatus; valid: boolean }) {
  if (status === "wishlist") return null;
  return (
    <Field label="Already played some? (optional)">
      <TextInput inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!valid} placeholder="Hours, e.g. 108" />
      <span className="text-small text-muted">Saved as earlier playtime, not a session.</span>
    </Field>
  );
}

function StoreField({ value, onChange, listId, options }: { value: string; onChange: (v: string) => void; listId: string; options: string[] }) {
  return (
    <Field label="Store or format (optional)">
      <TextInput value={value} onChange={(e) => onChange(e.target.value)} maxLength={60} placeholder="Steam, Physical…" list={listId} />
      <OwnedList id={listId} values={options} />
    </Field>
  );
}
