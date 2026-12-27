import { useMutation } from "@tanstack/react-query";
import { Button, PasswordInput, Wordmark } from "@zeta/ui";
import { useState } from "react";
import { ErrorBanner } from "../components/ErrorBanner.tsx";
import { Field } from "../components/Field.tsx";
import { api, read } from "../lib/api.ts";
import { useSessionChanged } from "../lib/auth.ts";
import { usePageTitle } from "../lib/usePageTitle.ts";

/** Shown instead of the app when login is on and this browser has no session. */
export function LoginScreen() {
  const sessionChanged = useSessionChanged();
  const [password, setPassword] = useState("");
  const login = useMutation({
    mutationFn: () => read(api.auth.login.$post({ json: { password } })),
    onSuccess: sessionChanged,
  });
  usePageTitle("Log in");

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-8 px-5 py-10">
      <Wordmark size={28} />
      <div>
        <h1 className="font-display text-display-l font-extrabold">Welcome back</h1>
        <p className="mt-2 text-muted">Enter your ZETA password.</p>
      </div>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          login.mutate();
        }}
      >
        <Field label="Password">
          <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" autoFocus required />
        </Field>
        <ErrorBanner error={login.error} />
        <Button type="submit" variant="primary" block disabled={!password || login.isPending}>
          {login.isPending ? "Checking…" : "Log in"}
        </Button>
      </form>
    </main>
  );
}
