import { MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH, type PasswordStrength, passwordScoreLabels } from "@zeta/shared";
import { Button, PasswordInput, PasswordStrengthMeter } from "@zeta/ui";
import { type ChangeEvent, useState } from "react";
import { suggestPassphrase, usePasswordStrength } from "../lib/password.ts";
import { Field } from "./Field.tsx";

/** The line under the meter: what to fix, or how long it would hold up. */
function strengthHint(s: PasswordStrength): string {
  if (!s.ok) return s.warning ?? s.suggestions[0] ?? "Add another word or two.";
  // zxcvbn says "3 years", "centuries" or "less than a second".
  const time = /^\d/.test(s.crackTime) ? `About ${s.crackTime}` : s.crackTime[0]!.toUpperCase() + s.crackTime.slice(1);
  return `${time} to crack.`;
}

/**
 * New password + confirm, with a strength meter, show/hide and a passphrase
 * suggestion. `problem` is why it can't be saved yet (null when it can). The
 * server holds new passwords to the same bar.
 */
export function useNewPassword(label = "New password") {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [suggested, setSuggested] = useState(false);
  const strength = usePasswordStrength(password);
  const mismatch = password !== confirm;
  const problem =
    password.length < MIN_PASSWORD_LENGTH
      ? `Use at least ${MIN_PASSWORD_LENGTH} characters`
      : !strength
        ? "Checking password…"
        : !strength.ok
          ? "Pick a stronger password"
          : mismatch
            ? "Passwords don't match"
            : null;
  const type = (set: (v: string) => void) => (e: ChangeEvent<HTMLInputElement>) => {
    set(e.target.value);
    setSuggested(false);
  };
  const suggest = async () => {
    const phrase = await suggestPassphrase();
    setPassword(phrase);
    setConfirm(phrase);
    setRevealed(true);
    setSuggested(true);
  };
  const fields = (
    <>
      <Field label={label}>
        <PasswordInput
          value={password}
          onChange={type(setPassword)}
          revealed={revealed}
          onRevealedChange={setRevealed}
          autoComplete="new-password"
          minLength={MIN_PASSWORD_LENGTH}
          maxLength={MAX_PASSWORD_LENGTH}
          aria-invalid={!!strength && !strength.ok && confirm.length > 0}
          required
        />
      </Field>
      {password && strength && (
        <PasswordStrengthMeter score={strength.score} label={passwordScoreLabels[strength.score]} hint={strengthHint(strength)} />
      )}
      <Field label="Confirm password">
        <PasswordInput
          value={confirm}
          onChange={type(setConfirm)}
          revealed={revealed}
          onRevealedChange={setRevealed}
          autoComplete="new-password"
          maxLength={MAX_PASSWORD_LENGTH}
          aria-invalid={confirm.length > 0 && mismatch}
          required
        />
      </Field>
      {/* Only nag once they've typed a confirmation; the meter covers strength. */}
      {confirm && mismatch && <p className="text-small text-status-dropped">Passwords don't match</p>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button type="button" size="sm" onClick={() => void suggest()}>
          Suggest a passphrase
        </Button>
        {suggested && <span className="text-small text-muted">Save it in your password manager before you go on.</span>}
      </div>
    </>
  );
  const reset = () => {
    setPassword("");
    setConfirm("");
    setRevealed(false);
    setSuggested(false);
  };
  return { password, problem, fields, reset };
}
