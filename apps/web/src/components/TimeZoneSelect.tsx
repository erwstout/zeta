import { NativeSelect } from "@zeta/ui";
import { useMemo } from "react";
import { timeZoneGroups } from "../lib/timeZone.ts";

export interface TimeZoneSelectProps {
  value: string;
  onValueChange: (timeZone: string) => void;
  disabled?: boolean;
}

export function TimeZoneSelect({ value, ...props }: TimeZoneSelectProps) {
  const groups = useMemo(() => timeZoneGroups(value), [value]);
  return <NativeSelect aria-label="Time zone" groups={groups} value={value} {...props} />;
}
