import { localTimeZone } from "@zeta/shared";
import { Button, SettingRow } from "@zeta/ui";
import { useEffect, useRef, useState } from "react";
import { ErrorBanner } from "../ErrorBanner.tsx";
import { browserTimeZone, timeIn, timeZoneCity } from "../../lib/timeZone.ts";
import { PartFailed } from "../QueryView.tsx";
import { Rows, Section } from "../Section.tsx";
import { TimeZoneSelect } from "../TimeZoneSelect.tsx";
import { useSettings } from "./useSettings.ts";

/** The server's time zone. Offers this device's when they differ. */
export function TimeZoneSettings() {
  const { settings, save } = useSettings();
  // Saved with a button: on a computer, typing in the list picks every zone on the way.
  const [picked, setPicked] = useState<string | null>(null);
  const select = useRef<HTMLSelectElement>(null);
  // The pressed button is gone after a save: keep the keyboard's place.
  useEffect(() => {
    if (save.isSuccess) select.current?.focus();
  }, [save.isSuccess]);
  const device = localTimeZone();
  const saved = settings.data && browserTimeZone(settings.data.timeZone);
  const shown = picked ?? saved;
  const time = shown && timeIn(shown);
  const saveZone = (timeZone: string) => save.mutate({ timeZone }, { onSuccess: () => setPicked(null) });

  return (
    <Section title="Time zone">
      <Rows>
        <SettingRow
          title="Server time zone"
          hint={`Sets the day for start and finish dates, Steam play and the 3 AM backup.${time ? ` It's ${time} there now.` : ""}`}
          stacked
          trailing={({ labelId, hintId }) =>
            shown && (
              <div className="flex flex-col items-start gap-3">
                <TimeZoneSelect
                  ref={select}
                  aria-labelledby={labelId}
                  aria-describedby={hintId}
                  value={shown}
                  disabled={save.isPending}
                  onValueChange={setPicked}
                />
                <div className="flex flex-wrap gap-2 empty:hidden">
                  {shown !== saved && (
                    <Button variant="primary" size="sm" disabled={save.isPending} onClick={() => saveZone(shown)}>
                      {save.isPending ? "Saving…" : "Save time zone"}
                    </Button>
                  )}
                  {shown !== device && (
                    <Button size="sm" disabled={save.isPending} onClick={() => saveZone(device)}>
                      Use this device's: {timeZoneCity(device)}
                    </Button>
                  )}
                </div>
              </div>
            )
          }
        />
      </Rows>
      <PartFailed title="Couldn't load this section" query={settings} />
      <ErrorBanner error={save.error} />
    </Section>
  );
}
