import { useMutation } from "@tanstack/react-query";
import type { LookupStatus } from "@zeta/shared";
import { TextInput } from "@zeta/ui";
import { useState } from "react";
import { api, read } from "../lib/api.ts";
import { useLookupsUpdated } from "../lib/lookups.ts";
import { useLateError } from "../lib/useLateError.ts";
import { ErrorBanner } from "./ErrorBanner.tsx";
import { Field } from "./Field.tsx";
import { FormButtons } from "./FormButtons.tsx";

/**
 * IGDB key entry (a free Twitch app). The server checks the key with Twitch
 * before saving; the secret is never shown again.
 */
export function IgdbKeyForm({ onSaved, onCancel }: { onSaved?: (s: LookupStatus) => void; onCancel?: () => void }) {
  const updated = useLookupsUpdated();
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const save = useMutation({
    mutationFn: () => read(api.lookups.igdb.$put({ json: { clientId: clientId.trim(), clientSecret: clientSecret.trim() } })),
    onSuccess: async (s) => {
      await updated(s);
      setClientSecret("");
      onSaved?.(s);
    },
    onError: useLateError("IGDB key not saved"),
  });

  return (
    <form
      className="flex flex-col gap-3 py-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <p className="text-small text-muted">
        At dev.twitch.tv, register an application (any name, redirect URL http://localhost), then copy its Client ID and a new Client Secret here. ZETA checks
        the key with Twitch before saving it.
      </p>
      <Field label="Client ID">
        {/* With a Cancel, I just opened the form with a button: start typing. */}
        <TextInput autoFocus={!!onCancel} value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" spellCheck={false} required />
      </Field>
      <Field label="Client secret">
        <TextInput type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} autoComplete="off" required />
      </Field>
      <ErrorBanner title="Key not saved" error={save.error} />
      <FormButtons
        label={save.isPending ? "Checking…" : "Save key"}
        disabled={!clientId.trim() || !clientSecret.trim() || save.isPending}
        onCancel={onCancel}
      />
    </form>
  );
}
