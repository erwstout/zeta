import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { AuthStatus } from "@zeta/shared";
import { Banner, Button, TextInput, Wordmark } from "@zeta/ui";
import { useEffect, useState } from "react";
import { Field } from "../components/Field.tsx";
import { api, keys, read } from "../lib/api.ts";

/** Shown instead of the app when login is on and this browser has no session. */
export function LoginScreen() {
  const qc = useQueryClient();
  const [password, setPassword] = useState("");
  const login = useMutation({
    mutationFn: () => read<AuthStatus>(api.auth.login.$post({ json: { password } })),
    onSuccess: (s) => {
      // Everything loaded before (and refused) needs loading again.
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== keys.auth[0] });
      qc.setQueryData(keys.auth, s);
    },
  });
  useEffect(() => {
    document.title = "Log in · ZETA";
  }, []);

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
          <TextInput type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" autoFocus required />
        </Field>
        {login.isError && <Banner tone="warn">{login.error.message}</Banner>}
        <Button type="submit" variant="primary" block disabled={!password || login.isPending}>
          {login.isPending ? "Checking…" : "Log in"}
        </Button>
      </form>
    </main>
  );
}
