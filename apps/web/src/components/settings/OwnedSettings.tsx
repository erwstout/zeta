import { MAX_NAME_LENGTH, platformNames } from "@zeta/shared";
import { Banner, Button, Chip, TextInput } from "@zeta/ui";
import { useState } from "react";
import { useSettings } from "./useSettings.ts";
import { PartFailed } from "../QueryView.tsx";
import { Rows, Section } from "../Section.tsx";

/** Common storefronts and formats; anything else can be typed in. */
const STOREFRONTS = ["Steam", "Epic Games Store", "GOG", "PlayStation Store", "Nintendo eShop", "Xbox Store", "itch.io", "Physical"];

/** Platforms and storefronts I own: offered first when adding or editing a game. */
export function OwnedSettings() {
  const { settings, save } = useSettings();
  const s = settings.data;
  return (
    <Section title="What I own">
      <Rows>
        <PickList
          title="Platforms"
          hint="Shown first when you add or edit a game."
          known={platformNames}
          value={s?.platforms ?? []}
          disabled={!s || save.isPending}
          onChange={(platforms) => save.mutate({ platforms })}
        />
        <PickList
          title="Storefronts and formats"
          hint="Where your games come from."
          known={STOREFRONTS}
          value={s?.storefronts ?? []}
          disabled={!s || save.isPending}
          onChange={(storefronts) => save.mutate({ storefronts })}
        />
      </Rows>
      <PartFailed title="Couldn't load this section" query={settings} />
      {save.isError && <Banner tone="warn">{save.error.message}</Banner>}
    </Section>
  );
}

function PickList({
  title,
  hint,
  known,
  value,
  disabled,
  onChange,
}: {
  title: string;
  hint: string;
  known: readonly string[];
  value: string[];
  disabled: boolean;
  onChange: (v: string[]) => void;
}) {
  const [other, setOther] = useState("");
  // Picked ones first (in the order picked), then the rest of the known list.
  const options = [...value, ...known.filter((k) => !value.includes(k))];
  const toggle = (name: string) => onChange(value.includes(name) ? value.filter((v) => v !== name) : [...value, name]);
  const add = () => {
    const name = other.trim();
    if (name && !value.includes(name)) onChange([...value, name]);
    setOther("");
  };
  return (
    <div className="flex flex-col gap-3 py-4">
      <div>
        <div className="font-semibold text-fg">{title}</div>
        <div className="text-small text-muted">{hint}</div>
      </div>
      <div role="group" aria-label={title} className="flex flex-wrap gap-2">
        {options.map((name) => (
          <Chip key={name} selected={value.includes(name)} disabled={disabled} onClick={() => toggle(name)}>
            {name}
          </Chip>
        ))}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <TextInput
          aria-label={`Add to ${title.toLowerCase()}`}
          value={other}
          onChange={(e) => setOther(e.target.value)}
          maxLength={MAX_NAME_LENGTH}
          placeholder="Another one…"
        />
        <Button type="submit" size="sm" disabled={!other.trim() || disabled}>
          Add
        </Button>
      </form>
    </div>
  );
}
