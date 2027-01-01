import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SensorsStatus } from "@zeta/shared";
import { Banner, Button, SettingRow } from "@zeta/ui";
import { api, authQuery, keys, read, sensorsQuery, writeAnswer } from "../../lib/api.ts";
import { useLateError } from "../../lib/useLateError.ts";
import { ErrorBanner } from "../ErrorBanner.tsx";
import { PartFailed } from "../QueryView.tsx";
import { Rows, Section } from "../Section.tsx";
import { SwitchRow } from "../SwitchRow.tsx";

/** Everything that is sent: people agree to this when they turn it on. Keep it in step with sensorsState on the server. */
const WHAT =
  "Sends the games you're playing (with cover, platforms, hours and progress), Up next, your last session, hours this week, and your backlog and finished counts.";

const PRIVACY = "Anyone who can see your Home Assistant sees these, even with ZETA's login on, and it keeps a history.";

/** Sensors in Home Assistant through an MQTT broker: off by default, and only possible with a broker. */
export function SensorSettings() {
  const qc = useQueryClient();
  const status = useQuery(sensorsQuery());
  const toggle = useMutation({
    mutationFn: async (enabled: boolean) => {
      // An answer to an older question must not undo the switch.
      await qc.cancelQueries({ queryKey: keys.sensors });
      return read(api.sensors.enabled.$put({ json: { enabled } }));
    },
    onSuccess: (s) => writeAnswer(qc, sensorsQuery(), s),
    onError: useLateError("Couldn't change the sensors"),
  });
  const s = status.data;
  return (
    <Section title="Home Assistant">
      <Rows>
        <OwnAddressRow />
        <SwitchRow
          title="Sensors"
          hint={s?.enabled ? connectionHint(s) : s?.removing ? removingHint(s) : `Off by default. ${WHAT} ${PRIVACY}`}
          checked={s?.enabled ?? false}
          disabled={!s || (!s.available && !s.enabled) || toggle.isPending}
          onChange={(on) => toggle.mutate(on)}
        />
      </Rows>
      <PartFailed title="Couldn't load the Home Assistant settings" query={status} />
      {s && !s.available && <NoBroker homeAssistant={s.homeAssistant} />}
      {s?.connection === "failed" && (
        <Banner tone="warn" title="Not connected">
          {s.error}
        </Banner>
      )}
      <ErrorBanner error={toggle.error} />
    </Section>
  );
}

/** A way out of Home Assistant's window, to ZETA's own port. Only there when opened through Home Assistant. */
function OwnAddressRow() {
  const address = useQuery(authQuery()).data?.ownAddress;
  if (!address) return null;
  return (
    <SettingRow
      title="Open in your browser"
      hint={
        <>
          Only works on your home network.
          <span className="block break-words">{address}</span>
        </>
      }
      trailing={
        <Button size="sm" asChild>
          <a href={address} target="_blank" rel="noreferrer">
            Open
          </a>
        </Button>
      }
    />
  );
}

function connectionHint({ connection }: SensorsStatus): string {
  if (connection === "connected") return "Connected. Look for the ZETA device in Home Assistant, under Settings → Devices & services → MQTT.";
  if (connection === "connecting") return "Connecting…";
  return "On, but not connected.";
}

const removingHint = ({ connection, available }: SensorsStatus) =>
  available && connection !== "failed" ? "Off. Removing them from Home Assistant…" : "Off, but still in Home Assistant. They go once ZETA reaches the broker.";

/** What to set up first. */
function NoBroker({ homeAssistant }: { homeAssistant: boolean }) {
  return homeAssistant ? (
    <Banner title="Needs the Mosquitto broker app">
      In Home Assistant, install Mosquitto broker from the app store and start it. Add the MQTT integration it offers under Settings → Devices & services. Then
      restart ZETA.
    </Banner>
  ) : (
    <Banner title="Needs an MQTT broker">
      Set <code>ZETA_MQTT_URL</code> to the broker your Home Assistant uses, such as mqtt://192.168.1.10:1883, then restart ZETA.
    </Banner>
  );
}
