import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button } from "../components/atoms/Button";
import { Chip } from "../components/atoms/Chip";
import { Switch } from "../components/atoms/Switch";
import { Banner } from "../components/molecules/Banner";
import { BarChart } from "../components/molecules/BarChart";
import { ChipGroup } from "../components/molecules/ChipGroup";
import { DurationStepper } from "../components/molecules/DurationStepper";
import { HoursInput } from "../components/molecules/HoursInput";
import { GameCover } from "../components/molecules/GameCover";
import { GameRow } from "../components/molecules/GameRow";
import { MetaGrid, ScreenHeader, SectionHeader } from "../components/molecules/MetaGrid";
import { MoreText } from "../components/molecules/MoreText";
import { OptionCard, StatusOption } from "../components/molecules/OptionCard";
import { PasswordStrengthMeter } from "../components/molecules/PasswordStrengthMeter";
import { RankRow } from "../components/molecules/RankRow";
import { SearchField } from "../components/molecules/SearchField";
import { SettingRow } from "../components/molecules/SettingRow";
import { StarRating } from "../components/molecules/StarRating";
import { StatBlock } from "../components/molecules/StatBlock";
import { useToast } from "../components/molecules/Toast";
import { gameStatuses } from "../theme/tokens";
import { sampleGames } from "./fixtures";

const meta: Meta = { title: "Molecules" };
export default meta;
const [g1, g2, g3, g4, g5] = sampleGames as [
  (typeof sampleGames)[0],
  (typeof sampleGames)[0],
  (typeof sampleGames)[0],
  (typeof sampleGames)[0],
  (typeof sampleGames)[0],
];

const Card = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="flex flex-col gap-3 rounded-2xl border border-line/60 bg-surface/40 p-5">
    <h2 className="font-display text-heading font-extrabold">{title}</h2>
    {children}
  </section>
);

export const All: StoryObj = {
  render: function Render() {
    const [rating, setRating] = useState(3.5);
    const [mins, setMins] = useState(90);
    const [hours, setHours] = useState(108 * 60);
    const [q, setQ] = useState("");
    const [chip, setChip] = useState("all");
    const [opt, setOpt] = useState("fresh");
    const [status, setStatus] = useState<(typeof gameStatuses)[number]>("playing");
    const [sync, setSync] = useState(true);
    const toast = useToast();
    return (
      <div className="grid max-w-5xl gap-5 md:grid-cols-2">
        <Card title="GameCover">
          <div className="flex gap-3">
            <GameCover game={g5} badge="queue" width={96} />
            <GameCover game={g1} badge="status" width={96} />
            <GameCover game={g3} selected width={96} onPress={() => {}} />
          </div>
        </Card>
        <Card title="GameRow">
          <GameRow game={g1} variant="session" minutes={95} subtitle="Today · Beat chapter 3" />
          <GameRow game={g2} variant="picker" onPress={() => {}} />
          <GameRow game={g4} variant="status" />
        </Card>
        <Card title="StatBlock">
          <div className="grid grid-cols-2 gap-3">
            <StatBlock value="23h 50m" label="This month" tone="accent" />
            <StatBlock value={12} label="Completed" />
          </div>
        </Card>
        <Card title="BarChart">
          <BarChart
            title="Playtime by month"
            format={(m) => `${m}h`}
            bars={["January", "February", "March", "April", "May", "June"].map((name, i) => ({ name, label: name[0]!, value: [12, 31, 0, 8, 24, 17][i]! }))}
          />
        </Card>
        <Card title="RankRow">
          <RankRow title="Hollow Tide" value="41h" fraction={1} onPress={() => {}} />
          <RankRow title="Role-playing" subtitle="3 games" value="18h" fraction={0.44} />
        </Card>
        <Card title="StarRating">
          <StarRating value={rating} onChange={setRating} />
          <StarRating value={4.5} size={18} />
        </Card>
        <Card title="DurationStepper">
          <DurationStepper minutes={mins} onChange={setMins} />
        </Card>
        <Card title="HoursInput">
          <HoursInput label="Hours" minutes={hours} onChange={setHours} extra={<Chip onClick={() => setHours(6720)}>Use Steam's 112h</Chip>} />
        </Card>
        <Card title="ChipGroup · SearchField">
          <SearchField value={q} onChange={setQ} />
          <ChipGroup aria-label="Filter" value={chip} onChange={setChip} options={["all", ...gameStatuses].map((s) => ({ value: s, label: s, count: 3 }))} />
        </Card>
        <Card title="Banner · Toast">
          <Banner tone="warn" title="Couldn't reach the game database" action={{ label: "Retry", onClick: () => {} }}>
            Art and details will fill in later.
          </Banner>
          <Banner>Import finished: 42 games added.</Banner>
          <Button onClick={() => toast({ text: "Logged 1h 30m", action: { label: "Undo", onClick: () => {} } })}>Show toast</Button>
        </Card>
        <Card title="SettingRow">
          <SettingRow
            title="Sync with Home Assistant"
            hint="Shows what you're playing on your dashboard"
            trailing={({ labelId }) => <Switch aria-labelledby={labelId} checked={sync} onCheckedChange={setSync} />}
          />
          <SettingRow title="Export library" hint="JSON, all your data" trailing={<Button size="sm">Export</Button>} />
        </Card>
        <Card title="PasswordStrengthMeter">
          <div className="flex flex-col gap-4">
            <PasswordStrengthMeter score={0} label="Very weak" hint="This is a heavily used password." />
            <PasswordStrengthMeter score={2} label="Fair" hint="Add more words that are less common." />
            <PasswordStrengthMeter score={3} label="Good" hint="About 3 years to crack." />
            <PasswordStrengthMeter score={4} label="Strong" hint="Centuries to crack." />
          </div>
        </Card>
        <Card title="OptionCard · StatusOption">
          <div role="radiogroup" aria-label="Start" className="flex flex-col gap-2">
            <OptionCard icon="plus" title="Start fresh" description="Add games one by one" selected={opt === "fresh"} onSelect={() => setOpt("fresh")} />
            <OptionCard
              icon="import"
              title="Import a list"
              description="CSV or another tracker's export"
              selected={opt === "import"}
              onSelect={() => setOpt("import")}
            />
          </div>
          <div role="radiogroup" aria-label="Status" className="flex flex-col">
            {gameStatuses.map((s) => (
              <StatusOption key={s} status={s} selected={status === s} onSelect={() => setStatus(s)} />
            ))}
          </div>
        </Card>
        <Card title="MoreText">
          <MoreText>
            {
              "You wake on a beach with no name and one oar. The tide is out, and it has been out for a year. Walk the sea floor, find the towns it left behind, and learn who pulled the plug. Trade with salt merchants, light the old lamps, and choose what to give back when the water finally turns. Every lamp you light changes the way home."
            }
          </MoreText>
        </Card>
        <Card title="MetaGrid · Headers">
          <ScreenHeader eyebrow="Your games" title="Library" onBack={() => {}} actions={<Button size="sm">Edit</Button>} />
          <SectionHeader title="Up next" action={{ label: "See all", onClick: () => {} }} />
          <MetaGrid
            items={[
              { label: "Platform", value: "Switch" },
              { label: "Owned", value: "Physical" },
              { label: "Played", value: "23h 50m" },
              { label: "Started", value: "Nov 20" },
            ]}
          />
        </Card>
      </div>
    );
  },
};
