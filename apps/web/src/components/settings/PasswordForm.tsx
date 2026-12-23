import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { AuthStatus } from "@zeta/shared";
import { Banner, Button, PasswordInput, useToast } from "@zeta/ui";
import { useState } from "react";
import { api, keys, read } from "../../lib/api.ts";
import { useLateError } from "../../lib/useLateError.ts";
import { Field } from "../Field.tsx";
import { useNewPassword } from "../NewPassword.tsx";

export type PasswordFormMode = "enable" | "change" | "disable";

export interface PasswordFormProps {
  /** Closes the form: it saved, or was cancelled. */
  onClose: () => void;
}

/** Turn login on, change the password, or turn login off. Rendered only while open: a new password loads a big word list. */
export function PasswordForm({ mode, onClose }: PasswordFormProps & { mode: PasswordFormMode }) {
  return mode === "disable" ? <DisableForm onClose={onClose} /> : <SetForm change={mode === "change"} onClose={onClose} />;
}

/** Saves the answer to a password change everywhere, and says so. */
function useSaved() {
  const qc = useQueryClient();
  const toast = useToast();
  return (s: AuthStatus, text: string) => {
    qc.setQueryData(keys.auth, s);
    // A password change logs the others out; turning login on or off starts over.
    void qc.invalidateQueries({ queryKey: keys.devices });
    toast({ text });
  };
}

function SetForm({ change, onClose }: PasswordFormProps & { change: boolean }) {
  const saved = useSaved();
  const [current, setCurrent] = useState("");
  const pw = useNewPassword(undefined, { autoFocus: !change });
  const save = useMutation({
    mutationFn: () => read(api.auth.password.$put({ json: { password: pw.password, currentPassword: change ? current : undefined } })),
    onSuccess: (s) => saved(s, change ? "Password changed. Other devices are logged out." : "Login is on"),
    onError: useLateError("Couldn't save the password"),
  });
  return (
    <form
      className="flex flex-col gap-3 py-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(undefined, { onSuccess: onClose });
      }}
    >
      {change && <CurrentPassword value={current} onChange={setCurrent} />}
      {pw.fields}
      {save.isError && <Banner tone="warn">{save.error.message}</Banner>}
      <Buttons label={change ? "Change password" : "Turn on login"} disabled={save.isPending || (change && !current) || !!pw.problem} onCancel={onClose} />
    </form>
  );
}

function DisableForm({ onClose }: PasswordFormProps) {
  const saved = useSaved();
  const [current, setCurrent] = useState("");
  const disable = useMutation({
    mutationFn: () => read(api.auth.password.$delete({ json: { password: current } })),
    onSuccess: (s) => saved(s, "Login is off"),
    onError: useLateError("Couldn't turn login off"),
  });
  return (
    <form
      className="flex flex-col gap-3 py-4"
      onSubmit={(e) => {
        e.preventDefault();
        disable.mutate(undefined, { onSuccess: onClose });
      }}
    >
      <CurrentPassword value={current} onChange={setCurrent} />
      <Banner tone="warn">Only turn login off on a home network you trust.</Banner>
      {disable.isError && <Banner tone="warn">{disable.error.message}</Banner>}
      <Buttons label="Turn off login" disabled={disable.isPending || !current} onCancel={onClose} />
    </form>
  );
}

const CurrentPassword = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <Field label="Current password">
    <PasswordInput value={value} onChange={(e) => onChange(e.target.value)} autoComplete="current-password" autoFocus required />
  </Field>
);

const Buttons = ({ label, disabled, onCancel }: { label: string; disabled: boolean; onCancel: () => void }) => (
  <div className="flex gap-2">
    <Button type="submit" variant="primary" size="sm" disabled={disabled}>
      {label}
    </Button>
    <Button type="button" size="sm" onClick={onCancel}>
      Cancel
    </Button>
  </div>
);
