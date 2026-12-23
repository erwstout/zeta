import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LoggedInDevice } from "@zeta/shared";
import { Banner, Button, SettingRow, useToast } from "@zeta/ui";
import { api, devicesQuery, keys, read } from "../../lib/api.ts";
import { formatDate, formatDateTime } from "../../lib/format.ts";
import { PartFailed } from "../QueryView.tsx";

const nameOf = (d: LoggedInDevice) => d.name ?? "Unknown device";

export interface DeviceRowsProps {
  /** Log out of this browser. */
  onLogout: () => void;
  loggingOut: boolean;
}

/** The devices logged in to ZETA, each with a way to log it out. Rows for the Login section. */
export function DeviceRows({ onLogout, loggingOut }: DeviceRowsProps) {
  const qc = useQueryClient();
  const toast = useToast();
  const devices = useQuery(devicesQuery());
  const loggedOut = (left: LoggedInDevice[], text: string) => {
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
  const error = logoutOne.error ?? logoutOthers.error;

  return (
    <>
      <SettingRow
        title="This device"
        hint={current ? `${nameOf(current)}. Logged in ${formatDate(current.loggedInAt)}.` : "Log out of ZETA in this browser."}
        trailing={<Button size="sm" disabled={loggingOut} onClick={onLogout}>Log out</Button>}
      />
      {others.map((d) => (
        <SettingRow
          key={d.id}
          title={nameOf(d)}
          hint={`${d.lastSeenAt ? `Last used ${formatDateTime(d.lastSeenAt)}. ` : ""}Logged in ${formatDate(d.loggedInAt)}.`}
          trailing={({ hintId }) => (
            <Button size="sm" aria-label={`Log out ${nameOf(d)}`} aria-describedby={hintId} disabled={busy} onClick={() => logoutOne.mutate(d)}>
              Log out
            </Button>
          )}
        />
      ))}
      {others.length > 1 && (
        <SettingRow
          title="All other devices"
          hint="Don't recognize one? Change your password: that logs them all out too."
          trailing={<Button size="sm" disabled={busy} onClick={() => logoutOthers.mutate()}>Log out all</Button>}
        />
      )}
      {error && <div className="py-3"><Banner tone="warn">{error.message}</Banner></div>}
      {devices.error && !devices.data && (
        <div className="py-3">
          <PartFailed title="Couldn't load your devices" error={devices.error} onRetry={() => void devices.refetch()} />
        </div>
      )}
    </>
  );
}
