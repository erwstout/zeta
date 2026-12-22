import { localTimeZone } from "@zeta/shared";
import { Banner, Button, SettingRow } from "@zeta/ui";
import { timeIn, timeZoneCity } from "../../lib/timeZone.ts";
import { Rows, Section } from "../Section.tsx";
import { TimeZoneSelect } from "../TimeZoneSelect.tsx";
import { useSettings } from "./useSettings.ts";

/** The server's time zone. Offers this device's when they differ. */
export function TimeZoneSettings() {
  const { settings, save } = useSettings();
  const device = localTimeZone();
  // Shows the pick while it saves.
  const current = (save.isPending && save.variables.timeZone) || settings.data?.timeZone;
  const time = current && timeIn(current);

  return (
    <Section title="Time zone">
      <Rows>
        <SettingRow
          title="Server time zone"
          hint={`Sets the day for Steam play and the 3 AM backup.${time ? ` It's ${time} there now.` : ""}`}
          stacked
          trailing={
            current && (
              <div className="flex flex-col items-start gap-3">
                <TimeZoneSelect value={current} disabled={save.isPending} onValueChange={(timeZone) => save.mutate({ timeZone })} />
                {current !== device && (
                  <Button size="sm" disabled={save.isPending} onClick={() => save.mutate({ timeZone: device })}>
                    Use this device's: {timeZoneCity(device)}
                  </Button>
                )}
              </div>
            )
          }
        />
      </Rows>
      {(save.isError || settings.isLoadingError) && <Banner tone="warn">{(save.error ?? settings.error)?.message}</Banner>}
    </Section>
  );
}
