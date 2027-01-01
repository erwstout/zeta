import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LoggedInDevice } from "@zeta/shared";
import { Button, SettingRow, useToast } from "@zeta/ui";
import { api, devicesQuery, keys, read, writeAnswer } from "../../lib/api.ts";
import { formatDate, formatDateTime } from "../../lib/format.ts";
import { useLateError } from "../../lib/useLateError.ts";
import { useSaveError } from "../../lib/useSaveError.ts";
import { ErrorBanner } from "../ErrorBanner.tsx";
import { PartFailed } from "../QueryView.tsx";

/** From before ZETA kept device names, and not used since: it gets a name on its next visit. */
const isOlder = (d: LoggedInDevice) => !d.name && !d.lastSeenAt;

const nameOf = (d: LoggedInDevice) => d.name ?? (isOlder(d) ? "Older login" : "Unknown device");

function detailsOf(d: LoggedInDevice) {
  const loggedIn = `Logged in ${formatDate(d.loggedInAt)}.`;
  if (isOlder(d)) return `${loggedIn} Gets a name when that device next opens ZETA.`;
  return d.lastSeenAt ? `Last used ${formatDateTime(d.lastSeenAt)}. ${loggedIn}` : loggedIn;
}

export interface DeviceRowsProps {
  /** Log out of this browser. Left out when it has no login of its own (Home Assistant's is enough). */
  onLogout?: () => void;
  loggingOut: boolean;
}

/** The devices logged in to ZETA, each with a way to log it out. Rows for the Login section. */
export function DeviceRows({ onLogout, loggingOut }: DeviceRowsProps) {
  const qc = useQueryClient();
  const toast = useToast();
  const devices = useQuery(devicesQuery());
  const loggedOut = async (left: LoggedInDevice[], text: string) => {
    await writeAnswer(qc, devicesQuery(), left);
    toast({ text });
  };
  const onLateError = useLateError("Couldn't log out the device");
  const onError = (err: Error) => {
    onLateError(err);
    // Refused because it was already gone, or no answer: show what is true now.
    void qc.invalidateQueries({ queryKey: keys.devices });
  };
  const logoutOne = useMutation({
    mutationFn: (d: LoggedInDevice) => read(api.auth.devices[":id"].$delete({ param: { id: d.id } })),
    onSuccess: (left, d) => loggedOut(left, `${nameOf(d)} is logged out`),
    onError,
  });
  const logoutOthers = useMutation({
    mutationFn: () => read(api.auth.devices.$delete()),
    onSuccess: (left) => loggedOut(left, onLogout ? "Every other device is logged out" : "Every device is logged out"),
    onError,
  });

  const current = devices.data?.find((d) => d.current);
  const others = devices.data?.filter((d) => !d.current) ?? [];
  const busy = logoutOne.isPending || logoutOthers.isPending;
  const error = useSaveError(logoutOne, logoutOthers);

  return (
    <>
      {onLogout && (
        <SettingRow
          title="This device"
          hint={current ? `${nameOf(current)}. Logged in ${formatDate(current.loggedInAt)}.` : "Log out of ZETA in this browser."}
          trailing={
            <Button size="sm" disabled={loggingOut} onClick={onLogout}>
              Log out
            </Button>
          }
        />
      )}
      {others.map((d) => (
        <SettingRow
          key={d.id}
          title={nameOf(d)}
          hint={detailsOf(d)}
          trailing={({ hintId }) => (
            <Button size="sm" aria-label={`Log out ${nameOf(d)}`} aria-describedby={hintId} disabled={busy} onClick={() => logoutOne.mutate(d)}>
              Log out
            </Button>
          )}
        />
      ))}
      {others.length > 0 && (
        <SettingRow
          title={others.length > 1 ? (onLogout ? "All other devices" : "All devices") : "Don't recognize a device?"}
          hint={others.length > 1 ? "Don't recognize one? Change your password: that logs them all out too." : "Change your password: that logs it out too."}
          trailing={
            // With one other device, its own button does this.
            others.length > 1 && (
              <Button size="sm" disabled={busy} onClick={() => logoutOthers.mutate()}>
                Log out all
              </Button>
            )
          }
        />
      )}
      {error && (
        <div className="py-3">
          <ErrorBanner error={error} />
        </div>
      )}
      {devices.isLoadingError && (
        <div className="py-3">
          <PartFailed title="Couldn't load your devices" query={devices} />
        </div>
      )}
    </>
  );
}
