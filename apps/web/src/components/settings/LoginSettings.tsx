import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AuthStatus } from "@zeta/shared";
import { Banner, Button, PasswordInput, SettingRow, useToast } from "@zeta/ui";
import { useState } from "react";
import { Field } from "../Field.tsx";
import { useNewPassword } from "../NewPassword.tsx";
import { useSessionChanged } from "../../lib/auth.ts";
import { api, authQuery, keys, read } from "../../lib/api.ts";
import { Rows, Section } from "../Section.tsx";
import { DeviceRows } from "./DeviceRows.tsx";

type Mode = null | "enable" | "change" | "disable";

/** Login on/off, change password, log out. */
export function LoginSettings() {
  const qc = useQueryClient();
  const sessionChanged = useSessionChanged();
  const toast = useToast();
  const auth = useQuery(authQuery());
  const [mode, setMode] = useState<Mode>(null);
  const [current, setCurrent] = useState("");
  const pw = useNewPassword();
  const close = (s: AuthStatus, text: string) => {
    qc.setQueryData(keys.auth, s);
    // A password change logs the others out; turning login on or off starts over.
    void qc.invalidateQueries({ queryKey: keys.devices });
    setMode(null);
    setCurrent("");
    pw.reset();
    toast({ text });
  };
  const setPassword = useMutation({
    mutationFn: () =>
      read(api.auth.password.$put({ json: { password: pw.password, currentPassword: mode === "change" ? current : undefined } })),
    onSuccess: (s) => close(s, mode === "change" ? "Password changed. Other devices are logged out." : "Login is on"),
  });
  const disable = useMutation({
    mutationFn: () => read(api.auth.password.$delete({ json: { password: current } })),
    onSuccess: (s) => close(s, "Login is off"),
  });
  const logout = useMutation({
    mutationFn: () => read(api.auth.logout.$post()),
    onSuccess: sessionChanged,
  });
  const open = (m: Mode) => {
    setMode(m);
    setCurrent("");
    pw.reset();
    setPassword.reset();
    disable.reset();
  };

  const enabled = auth.data?.enabled ?? false;
  const error = setPassword.error ?? disable.error ?? logout.error;

  return (
    <Section title="Login">
      <Rows>
        <SettingRow
          title={enabled ? "Password is on" : "Login is off"}
          hint={enabled ? "Every device needs the password: again after 30 days without use, and at least every 90 days." : "Anyone on your network can open ZETA."}
          trailing={
            mode ? undefined : enabled ? (
              <div className="flex flex-wrap justify-end gap-2">
                <Button size="sm" onClick={() => open("change")}>Change</Button>
                <Button size="sm" onClick={() => open("disable")}>Turn off</Button>
              </div>
            ) : (
              <Button size="sm" variant="primary" onClick={() => open("enable")}>Turn on</Button>
            )
          }
        />
        {mode && (
          <form
            className="flex flex-col gap-3 py-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (mode === "disable") disable.mutate();
              else setPassword.mutate();
            }}
          >
            {mode !== "enable" && (
              <Field label="Current password">
                <PasswordInput value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
              </Field>
            )}
            {mode === "disable" ? (
              <Banner tone="warn">Only turn login off on a home network you trust.</Banner>
            ) : (
              pw.fields
            )}
            <div className="flex gap-2">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={setPassword.isPending || disable.isPending || (mode !== "enable" && !current) || (mode !== "disable" && !!pw.problem)}
              >
                {mode === "disable" ? "Turn off login" : mode === "change" ? "Change password" : "Turn on login"}
              </Button>
              <Button type="button" size="sm" onClick={() => setMode(null)}>Cancel</Button>
            </div>
          </form>
        )}
        {enabled && !mode && (
          <DeviceRows onLogout={() => logout.mutate()} loggingOut={logout.isPending} />
        )}
      </Rows>
      {error && <Banner tone="warn">{error.message}</Banner>}
    </Section>
  );
}
