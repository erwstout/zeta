import type { DiscoverPick } from "@zeta/shared";
import { Art, Button, MoreText, Sheet } from "@zeta/ui";
import { igdbArtSeed } from "../lib/games.ts";
import { addPickAction } from "../lib/picks.ts";

export interface PickSheetProps {
  pick: DiscoverPick | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: (pick: DiscoverPick) => void;
  /** Leave out for no Hide button. */
  onHide?: (pick: DiscoverPick) => void;
  adding?: boolean;
}

/** A suggested game that isn't in the library yet: art, details, why, Add and (on Discover) Hide. Games not out yet go on the wishlist. */
export function PickSheet({ pick, open, onOpenChange, onAdd, onHide, adding }: PickSheetProps) {
  if (!pick) return null;
  const add = addPickAction(pick);
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={pick.title}
      description={[pick.releaseYear ?? (pick.comingSoon ? "Coming soon" : null), pick.genres.join(", ")].filter(Boolean).join(" · ") || undefined}
      footer={
        <div className="flex gap-2">
          <Button variant="primary" icon={add.icon} className="flex-1" disabled={adding} onClick={() => onAdd(pick)}>
            {add.label}
          </Button>
          {onHide && (
            <Button
              icon="hide"
              onClick={() => {
                onOpenChange(false);
                onHide(pick);
              }}
            >
              Hide
            </Button>
          )}
        </div>
      }
    >
      {/* self-start on the art: a flex row would stretch it to the height of the text. */}
      <div className="flex gap-4">
        <Art src={pick.coverUrl} title={pick.title} seed={igdbArtSeed(pick.igdbId)} shape="cover" width={112} className="self-start rounded-lg" />
        <div className="flex min-w-0 flex-col gap-2">
          <p className="font-semibold text-accent">{pick.why}</p>
          {pick.comingSoon && <p className="text-small text-muted">Not out yet.</p>}
          {pick.summary ? <MoreText key={pick.key}>{pick.summary}</MoreText> : <p className="text-small text-muted">No summary on IGDB.</p>}
        </div>
      </div>
    </Sheet>
  );
}
