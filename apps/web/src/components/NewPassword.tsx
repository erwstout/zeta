import { TextInput } from "@zeta/ui";
import { useState } from "react";
import { Field } from "./Field.tsx";

export const MIN_PASSWORD = 8;

/** New password + confirm. `problem` is why it can't be saved yet (null when it can). */
export function useNewPassword(label = "New password") {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const problem =
    password.length < MIN_PASSWORD
      ? `Use at least ${MIN_PASSWORD} characters`
      : password !== confirm
        ? "Passwords don't match"
        : null;
  const fields = (
    <>
      <Field label={label}>
        <TextInput type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={MIN_PASSWORD} required />
      </Field>
      <Field label="Confirm password">
        <TextInput type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
      </Field>
      {/* Only nag once they've typed a confirmation. */}
      {confirm && problem && <p className="text-small text-status-dropped">{problem}</p>}
    </>
  );
  const reset = () => {
    setPassword("");
    setConfirm("");
  };
  return { password, problem, fields, reset };
}
