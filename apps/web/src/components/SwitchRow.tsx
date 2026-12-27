import { SettingRow, type SettingRowProps, Switch } from "@zeta/ui";

export interface SwitchRowProps extends Pick<SettingRowProps, "title" | "hint"> {
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}

/** A setting that is on or off. The title and hint name the switch for screen readers. */
export function SwitchRow({ title, hint, checked, disabled, onChange }: SwitchRowProps) {
  return (
    <SettingRow
      title={title}
      hint={hint}
      trailing={({ labelId, hintId }) => (
        <Switch aria-labelledby={labelId} aria-describedby={hint ? hintId : undefined} checked={checked} disabled={disabled} onCheckedChange={onChange} />
      )}
    />
  );
}
