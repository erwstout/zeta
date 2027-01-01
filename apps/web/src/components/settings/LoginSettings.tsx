import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AuthStatus } from "@zeta/shared";
import { Button, SettingRow } from "@zeta/ui";
import { useState } from "react";
import { ErrorBanner } from "../ErrorBanner.tsx";
import { api, authQuery, keys, read, writeAnswer } from "../../lib/api.ts";
import { useSessionChanged } from "../../lib/auth.ts";
import { useLateError } from "../../lib/useLateError.ts";
import { useReturnFocus } from "../../lib/useReturnFocus.ts";
import { PartFailed } from "../QueryView.tsx";
import { Rows, Section } from "../Section.tsx";
import { SwitchRow } from "../SwitchRow.tsx";
import { DeviceRows } from "./DeviceRows.tsx";
import { PasswordForm, type PasswordFormMode } from "./PasswordForm.tsx";

function hintFor({ enabled, locked, homeAssistant, skipPassword }: AuthStatus) {
  if (locked) return "This ZETA is shared, so its password can't be changed or turned off here.";
  if (skipPassword) return "Only asked at ZETA's own address. Here, Home Assistant's login is enough.";
  if (enabled) return "A login lasts 90 days, or 30 without use.";
  return homeAssistant ? "Anyone on your network can open ZETA, and so can your Home Assistant's administrators." : "Anyone on your network can open ZETA.";
}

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
            hint={hintFor(s)}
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
          {s.enabled && s.homeAssistant && !s.locked && !mode && <SkipPasswordRow on={!!s.skipPassword} />}
          {mode && <PasswordForm mode={mode} onClose={() => setMode(null)} />}
          {s.enabled && !mode && <DeviceRows onLogout={s.skipPassword ? undefined : () => logout.mutate()} loggingOut={logout.isPending} />}
        </Rows>
      )}
      <ErrorBanner error={logout.error} />
    </Section>
  );
}

/** Lets Home Assistant's login be enough there. Turning it off asks for the password here at once. */
function SkipPasswordRow({ on }: { on: boolean }) {
  const qc = useQueryClient();
  const sessionChanged = useSessionChanged();
  const save = useMutation({
    mutationFn: (skipPassword: boolean) => read(api.auth["home-assistant"].$put({ json: { skipPassword } })),
    onSuccess: async (s) => {
      if (!s.authenticated) return sessionChanged(s);
      await writeAnswer(qc, authQuery(), s);
      // Whether one of them is this device depends on it.
      await qc.invalidateQueries({ queryKey: keys.devices });
    },
    onError: useLateError("Couldn't change the login"),
  });
  return (
    <>
      <SwitchRow
        title="Skip the password in Home Assistant"
        hint="Every administrator of your Home Assistant can then open ZETA there without it. At ZETA's own address it is still asked."
        checked={on}
        disabled={save.isPending}
        onChange={(skip) => save.mutate(skip)}
      />
      {save.error && (
        <div className="py-3">
          <ErrorBanner error={save.error} />
        </div>
      )}
    </>
  );
}
