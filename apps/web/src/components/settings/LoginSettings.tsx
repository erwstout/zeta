import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AuthStatus } from "@zeta/shared";
import { Banner, Button, SectionHeader, SettingRow, TextInput, useToast } from "@zeta/ui";
import { useState } from "react";
import { Field } from "../Field.tsx";
import { useNewPassword } from "../NewPassword.tsx";
import { api, authQuery, keys, read } from "../../lib/api.ts";

type Mode = null | "enable" | "change" | "disable";

/** Login on/off, change password, log out. */
export function LoginSettings() {
  const qc = useQueryClient();
  const toast = useToast();
  const auth = useQuery(authQuery());
  const [mode, setMode] = useState<Mode>(null);
  const [current, setCurrent] = useState("");
  const pw = useNewPassword();
  const close = (s: AuthStatus, text: string) => {
    qc.setQueryData(keys.auth, s);
    setMode(null);
    setCurrent("");
    pw.reset();
    toast({ text });
  };
  const setPassword = useMutation({
    mutationFn: () =>
      read<AuthStatus>(api.auth.password.$put({ json: { password: pw.password, currentPassword: mode === "change" ? current : undefined } })),
    onSuccess: (s) => close(s, mode === "change" ? "Password changed. Other devices are logged out." : "Login is on"),
  });
  const disable = useMutation({
    mutationFn: () => read<AuthStatus>(api.auth.password.$delete({ json: { password: current } })),
    onSuccess: (s) => close(s, "Login is off"),
  });
  const logout = useMutation({
    mutationFn: () => read<AuthStatus>(api.auth.logout.$post()),
    onSuccess: (s) => {
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== keys.auth[0] });
      qc.setQueryData(keys.auth, s);
    },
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
    <section className="flex flex-col gap-3">
      <SectionHeader title="Login" />
      <div className="flex flex-col divide-y divide-line rounded-xl bg-surface px-4">
        <SettingRow
          title={enabled ? "Password is on" : "Login is off"}
          hint={enabled ? "Every device needs the password. Sessions last 30 days." : "Anyone on your network can open ZETA."}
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
                <TextInput type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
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
          <SettingRow
            title="This device"
            hint="Log out of ZETA in this browser."
            trailing={<Button size="sm" disabled={logout.isPending} onClick={() => logout.mutate()}>Log out</Button>}
          />
        )}
      </div>
      {error && <Banner tone="warn">{error.message}</Banner>}
    </section>
  );
}
