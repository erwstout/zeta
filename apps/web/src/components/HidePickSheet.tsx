import type { DiscoverPick, HidePick } from "@zeta/shared";
import { Button, OptionCard, Sheet } from "@zeta/ui";
import { useEffect, useState } from "react";

type Choice = { reason?: HidePick["reason"]; genre?: string };

export interface HidePickSheetProps {
  pick: DiscoverPick | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onHide: (choice: Omit<HidePick, "key">) => void;
}

/** Hide a pick for good, with an optional reason that teaches Discover. */
export function HidePickSheet({ pick, open, onOpenChange, onHide }: HidePickSheetProps) {
  const [choice, setChoice] = useState<Choice>({});
  useEffect(() => {
    if (open) setChoice({});
  }, [open]);
  if (!pick) return null;
  const options: (Choice & { id: string; title: string; description: string })[] = [
    { id: "notInterested", reason: "notInterested", title: "Not interested", description: "Don't suggest this game again." },
    {
      id: "played",
      reason: "played",
      title: "Already played",
      description: pick.entryId ? "You can mark it completed next." : "You can add it as completed next.",
    },
    ...pick.genres.slice(0, 2).map((genre) => ({
      id: `genre:${genre}`,
      reason: "genre" as const,
      genre,
      title: `Not into ${genre}`,
      description: "Suggest fewer games like this.",
    })),
  ];
  const selectedId = choice.reason === "genre" ? `genre:${choice.genre}` : choice.reason;
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={`Hide ${pick.title}?`}
      description="Why? Optional. Hidden picks can be restored in Settings."
      footer={
        <Button
          variant="primary"
          block
          icon="hide"
          onClick={() => {
            onHide(choice);
            onOpenChange(false);
          }}
        >
          Hide
        </Button>
      }
    >
      <div role="radiogroup" aria-label="Reason" className="flex flex-col gap-2">
        {options.map((o) => (
          <OptionCard
            key={o.id}
            title={o.title}
            description={o.description}
            selected={selectedId === o.id}
            onSelect={() => setChoice(selectedId === o.id ? {} : { reason: o.reason, genre: o.genre })}
          />
        ))}
      </div>
    </Sheet>
  );
}
