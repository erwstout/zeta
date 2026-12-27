import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LoggedInDevice } from "@zeta/shared";
import { Banner, Button, SettingRow, useToast } from "@zeta/ui";
import { api, devicesQuery, keys, read } from "../../lib/api.ts";
import { formatDate, formatDateTime } from "../../lib/format.ts";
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
  /** Log out of this browser. */
  onLogout: () => void;
  loggingOut: boolean;
  /** The password can't be changed here, so don't advise it. */
  locked?: boolean;
}

/** The devices logged in to ZETA, each with a way to log it out. Rows for the Login section. */
export function DeviceRows({ onLogout, loggingOut, locked }: DeviceRowsProps) {
  const qc = useQueryClient();
  const toast = useToast();
  const devices = useQuery(devicesQuery());
  const loggedOut = async (left: LoggedInDevice[], text: string) => {
    // A list still loading was read before this, and would bring the device back.
    await qc.cancelQueries({ queryKey: keys.devices });
    qc.setQueryData(keys.devices, left);
    toast({ text });
  };
  // Refused because it was already gone, or no answer: show what is true now.
  const onError = () => void qc.invalidateQueries({ queryKey: keys.devices });
  const logoutOne = useMutation({
    mutationFn: (d: LoggedInDevice) => read(api.auth.devices[":id"].$delete({ param: { id: d.id } })),
    onSuccess: (left, d) => loggedOut(left, `${nameOf(d)} is logged out`),
    onError,
  });
  const logoutOthers = useMutation({
    mutationFn: () => read(api.auth.devices.$delete()),
    onSuccess: (left) => loggedOut(left, "Every other device is logged out"),
    onError,
  });

  const current = devices.data?.find((d) => d.current);
  const others = devices.data?.filter((d) => !d.current) ?? [];
  const busy = logoutOne.isPending || logoutOthers.isPending;
  const several = others.length > 1;
  const changePassword = several ? "Don't recognize one? Change your password: that logs them all out too." : "Change your password: that logs it out too.";
  const error = logoutOne.error ?? logoutOthers.error;

  return (
    <>
      <SettingRow
        title="This device"
        hint={current ? `${nameOf(current)}. Logged in ${formatDate(current.loggedInAt)}.` : "Log out of ZETA in this browser."}
        trailing={
          <Button size="sm" disabled={loggingOut} onClick={onLogout}>
            Log out
          </Button>
        }
      />
      {others.map((d) => (
        <SettingRow
          key={d.id}
          title={nameOf(d)}
          hint={detailsOf(d)}
          trailing={({ hintId }) => (
            <Button
              size="sm"
              aria-label={`Log out ${nameOf(d)}`}
              aria-describedby={hintId}
              disabled={busy}
              onClick={() => {
                logoutOthers.reset();
                logoutOne.mutate(d);
              }}
            >
              Log out
            </Button>
          )}
        />
      ))}
      {/* One other device has its own button: this row is then only the advice. */}
      {(several || (others.length === 1 && !locked)) && (
        <SettingRow
          title={several ? "All other devices" : "Don't recognize a device?"}
          hint={locked ? "They can log in again with the password." : changePassword}
          trailing={
            several && (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => {
                  logoutOne.reset();
                  logoutOthers.mutate();
                }}
              >
                Log out all
              </Button>
            )
          }
        />
      )}
      {error && (
        <div className="py-3">
          <Banner tone="warn">{error.message}</Banner>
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
