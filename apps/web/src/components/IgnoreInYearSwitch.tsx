import { SwitchRow, type SwitchRowProps } from "./SwitchRow.tsx";

/** Leaves a completed game out of Home's yearly finished number. Only for completed games. */
export const IgnoreInYearSwitch = (props: Pick<SwitchRowProps, "checked" | "onChange">) => (
  <SwitchRow title="Ignore in “Completed this year” stats" {...props} />
);
