import { useMutation, useQuery } from "@tanstack/react-query";
import { Button, SettingRow } from "@zeta/ui";
import { useState } from "react";
import { ErrorBanner } from "../ErrorBanner.tsx";
import { api, authQuery, read } from "../../lib/api.ts";
import { useSessionChanged } from "../../lib/auth.ts";
import { useLateError } from "../../lib/useLateError.ts";
import { useReturnFocus } from "../../lib/useReturnFocus.ts";
import { PartFailed } from "../QueryView.tsx";
import { Rows, Section } from "../Section.tsx";
import { DeviceRows } from "./DeviceRows.tsx";
import { PasswordForm, type PasswordFormMode } from "./PasswordForm.tsx";

/** Login on/off, change password, log out. */
export function LoginSettings() {
  const sessionChanged = useSessionChanged();
  const auth = useQuery(authQuery());
  const [mode, setMode] = useState<PasswordFormMode | null>(null);
  const button = useReturnFocus(mode !== null);
  const logout = useMutation({
    mutationFn: () => read(api.auth.logout.$post()),
    onSuccess: sessionChanged,
    onError: useLateError("Couldn't log out"),
  });

  const s = auth.data;
  return (
    <Section title="Login">
      <PartFailed title="Couldn't check whether login is on" query={auth} />
      {s && (
        <Rows>
          <SettingRow
            title={s.enabled ? "Password is on" : "Login is off"}
            hint={
              s.locked
                ? "This ZETA is shared, so its password can't be changed or turned off here."
                : s.enabled
                  ? "A login lasts 90 days, or 30 without use."
                  : "Anyone on your network can open ZETA."
            }
            trailing={
              mode || s.locked ? undefined : s.enabled ? (
                <div className="flex flex-wrap justify-end gap-2">
                  <Button ref={button} size="sm" onClick={() => setMode("change")}>
                    Change
                  </Button>
                  <Button size="sm" onClick={() => setMode("disable")}>
                    Turn off
                  </Button>
                </div>
              ) : (
                <Button ref={button} size="sm" variant="primary" onClick={() => setMode("enable")}>
                  Turn on
                </Button>
              )
            }
          />
          {mode && <PasswordForm mode={mode} onClose={() => setMode(null)} />}
          {s.enabled && !mode && <DeviceRows onLogout={() => logout.mutate()} loggingOut={logout.isPending} />}
        </Rows>
      )}
      <ErrorBanner error={logout.error} />
    </Section>
  );
}
