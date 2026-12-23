import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Art } from "../components/atoms/Art";
import { Button } from "../components/atoms/Button";
import { Checkbox } from "../components/atoms/Checkbox";
import { Chip } from "../components/atoms/Chip";
import { Icon, icons, type IconName } from "../components/atoms/Icon";
import { IconButton } from "../components/atoms/IconButton";
import { Label } from "../components/atoms/Label";
import { NumberBadge } from "../components/atoms/NumberBadge";
import { PasswordInput } from "../components/atoms/PasswordInput";
import { PageDots, ProgressBar } from "../components/atoms/ProgressBar";
import { Radio, RadioGroup } from "../components/atoms/Radio";
import { NativeSelect } from "../components/atoms/NativeSelect";
import { Select } from "../components/atoms/Select";
import { Star } from "../components/atoms/Star";
import { StatusPill } from "../components/atoms/StatusPill";
import { Switch } from "../components/atoms/Switch";
import { TextInput, Textarea } from "../components/atoms/TextInput";
import { Wordmark } from "../components/atoms/Wordmark";
import { type PlaceholderPattern, placeholderPatternFor, placeholderPatternNames } from "../lib/placeholderArt";
import { gameStatuses } from "../theme/tokens";

const meta: Meta = { title: "Atoms" };

/** A seed that lands on each scene, so the story can show them all through `Art`. */
const sceneSeeds = {} as Record<PlaceholderPattern, string>;
for (let i = 0; Object.keys(sceneSeeds).length < placeholderPatternNames.length; i++) {
  const name = placeholderPatternFor(`scene ${i}`);
  sceneSeeds[name] ??= `scene ${i}`;
}
export default meta;

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="flex flex-col gap-3 rounded-2xl border border-line/60 bg-surface/40 p-5">
    <h2 className="font-display text-heading font-extrabold">{title}</h2>
    <div className="flex flex-wrap items-center gap-3">{children}</div>
  </section>
);

export const All: StoryObj = {
  render: function Render() {
    const [sw, setSw] = useState(true);
    const [chip, setChip] = useState("all");
    return (
      <div className="grid max-w-5xl gap-5 md:grid-cols-2">
        <Section title="Wordmark">
          <Wordmark size={32} />
        </Section>
        <Section title="Button">
          <Button variant="primary" icon="play">
            Log session
          </Button>
          <Button>Ghost</Button>
          <Button variant="dashed" icon="plus">
            Add
          </Button>
          <Button size="sm">Small</Button>
        </Section>
        <Section title="IconButton">
          <IconButton icon="more" label="More" />
          <span className="rounded-lg p-2" style={{ background: "linear-gradient(135deg,#C2477A,#3B1E54)" }}>
            <IconButton variant="overlay" icon="chevron-left" label="Back" />
          </span>
          <IconButton variant="primary" icon="plus" label="Add game" />
        </Section>
        <Section title="Chip">
          {["all", "playing", "backlog"].map((c) => (
            <Chip key={c} selected={chip === c} count={c === "all" ? 42 : 7} onClick={() => setChip(c)}>
              {c}
            </Chip>
          ))}
          <Chip icon="clock">1h</Chip>
        </Section>
        <Section title="StatusPill">
          {gameStatuses.map((s) => (
            <StatusPill key={s} status={s} />
          ))}
          <StatusPill status="playing" size="lg" />
        </Section>
        <Section title="Switch · Checkbox · Radio">
          <Switch checked={sw} onCheckedChange={setSw} aria-label="Demo switch" />
          <Switch aria-label="Off switch" />
          <Checkbox defaultChecked aria-label="Checked" />
          <Checkbox aria-label="Unchecked" />
          <RadioGroup defaultValue="a" className="flex" aria-label="Demo radio">
            <Radio value="a" aria-label="A" />
            <Radio value="b" aria-label="B" />
          </RadioGroup>
        </Section>
        <Section title="TextInput · Select · NativeSelect · Textarea">
          <div className="flex w-full flex-col gap-2">
            <Label htmlFor="note" caps>
              Note
            </Label>
            <TextInput id="note" placeholder="e.g. Beat chapter 3" />
            <PasswordInput aria-label="Password" defaultValue="violin ember dusk" />
            <Select
              aria-label="Platform"
              placeholder="Platform"
              options={[
                { value: "pc", label: "PC" },
                { value: "switch", label: "Switch" },
              ]}
            />
            <Select
              size="sm"
              aria-label="Sort"
              defaultValue="recent"
              options={[
                { value: "recent", label: "Recently played" },
                { value: "az", label: "A–Z" },
              ]}
            />
            <NativeSelect
              aria-label="Time zone"
              value="America/New_York"
              onValueChange={() => {}}
              groups={[
                { label: "America", options: [{ value: "America/New_York", label: "New York" }] },
                { label: "Europe", options: [{ value: "Europe/Paris", label: "Paris" }] },
              ]}
            />
            <NativeSelect aria-label="Game" placeholder="Pick a game" value="" onValueChange={() => {}} options={[{ value: "1", label: "Tunic" }]} />
            <NativeSelect size="sm" aria-label="Log filter" value="all" onValueChange={() => {}} options={[{ value: "all", label: "All games" }]} />
            <Textarea placeholder="Notes" />
          </div>
        </Section>
        <Section title="Star · ProgressBar · PageDots">
          <Star fill={100} />
          <Star fill={50} />
          <Star fill={0} />
          <div className="flex w-full flex-col gap-3">
            <ProgressBar value={75} label="Demo" />
            <PageDots count={3} active={0} />
          </div>
        </Section>
        <Section title="Icon">
          {(Object.keys(icons) as IconName[]).map((n) => (
            <span key={n} title={n} className="flex w-20 flex-col items-center gap-1 text-[11px] text-muted">
              <Icon name={n} className="text-fg" />
              {n}
            </span>
          ))}
        </Section>
        <Section title="Art · NumberBadge">
          <Art title="Hollow Tide" width={76} showTitle />
          <Art title="Neon Meridian" width={76} showTitle />
          <Art title="Mire & Moss" shape="square" width={46} />
          <Art title="Lumen Drift" shape="avatar" width={30} />
          <NumberBadge value={1} />
          <NumberBadge value={2} size="lg" />
        </Section>
        <Section title="Placeholder art (no cover)">
          {placeholderPatternNames.map((n) => (
            <span key={n} className="flex flex-col items-center gap-2 text-[11px] text-muted">
              <Art title={n} seed={sceneSeeds[n]} width={96} showTitle />
              <span className="flex items-end gap-2">
                <Art title={n} seed={sceneSeeds[n]} shape="square" width={46} />
                <Art title={n} seed={sceneSeeds[n]} width={28} />
              </span>
            </span>
          ))}
        </Section>
        <Section title="Placeholder art · hero">
          {(["synthwave", "quilt", "waves", "racer"] as const).map((n) => (
            <Art key={n} title={n} seed={sceneSeeds[n]} shape="hero" className="h-40 w-full max-w-md rounded-lg" />
          ))}
        </Section>
      </div>
    );
  },
};
