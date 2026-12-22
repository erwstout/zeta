import { NativeSelect, type NativeSelectProps } from "@zeta/ui";
import { useMemo } from "react";
import { timeZoneGroups } from "../lib/timeZone.ts";

/** Picks a time zone. `value` is in the browser's spelling (see browserTimeZone). Label it. */
export function TimeZoneSelect({ value, ...props }: Omit<NativeSelectProps, "groups">) {
  const groups = useMemo(() => timeZoneGroups(value), [value]);
  return <NativeSelect groups={groups} value={value} {...props} />;
}
