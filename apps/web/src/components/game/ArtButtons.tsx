import type { ArtKind, LibraryEntry } from "@zeta/shared";
import { Button, ProgressBar, reducedMotion, useToast } from "@zeta/ui";
import { useRef } from "react";
import { imageAccept } from "../../lib/api.ts";
import { useCustomArt, useRestoreArt } from "../../lib/games.ts";

const artNames = { cover: "cover", hero: "hero image" } as const;

/** Back to the top, where the hero and cover show the change. */
function scrollToTop() {
  window.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" });
}

/** Upload, replace or remove my own cover or hero, with progress while it uploads. */
export function ArtButtons({ entry, kind }: { entry: LibraryEntry; kind: ArtKind }) {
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
        accept={imageAccept}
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
      {error && (
        <p role="alert" className="w-full text-small text-status-dropped">
          {error.message}
        </p>
      )}
    </div>
  );
}

/** For IGDB games: download IGDB's cover and hero again, e.g. after an old upload replaced them. Uploads stay. */
export function RestoreArtButton({ entry }: { entry: LibraryEntry }) {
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
      {restore.isError && (
        <p role="alert" className="w-full text-small text-status-dropped">
          {restore.error.message}
        </p>
      )}
    </div>
  );
}
