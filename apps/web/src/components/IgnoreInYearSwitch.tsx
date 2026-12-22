import { SettingRow, Switch } from "@zeta/ui";

/** Leaves a completed game out of Home's yearly finished number. Only for completed games. */
export function IgnoreInYearSwitch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <SettingRow
      title="Ignore in “Completed this year” stats"
      trailing={({ labelId }) => <Switch aria-labelledby={labelId} checked={checked} onCheckedChange={onChange} />}
    />
  );
}
