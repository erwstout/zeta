import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { LookupStatus } from "@zeta/shared";
import { Banner, Button, TextInput } from "@zeta/ui";
import { useState } from "react";
import { api, keys, read } from "../lib/api.ts";
import { Field } from "./Field.tsx";

/**
 * IGDB key entry (a free Twitch app). The server checks the key with Twitch
 * before saving; the secret is never shown again.
 */
export function IgdbKeyForm({ onSaved, onCancel }: { onSaved?: (s: LookupStatus) => void; onCancel?: () => void }) {
  const qc = useQueryClient();
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const save = useMutation({
    mutationFn: () => read<LookupStatus>(api.lookups.igdb.$put({ json: { clientId: clientId.trim(), clientSecret: clientSecret.trim() } })),
    onSuccess: (s) => {
      qc.setQueryData(keys.lookups, s);
      void qc.invalidateQueries({ queryKey: ["lookups", "search"] });
      void qc.invalidateQueries({ queryKey: keys.discover, exact: true });
    void qc.invalidateQueries({ queryKey: keys.discover, exact: true });
      setClientSecret("");
      onSaved?.(s);
    },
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
        At dev.twitch.tv, register an application (any name, redirect URL http://localhost), then copy its Client ID
        and a new Client Secret here. ZETA checks the key with Twitch before saving it.
      </p>
      <Field label="Client ID">
        <TextInput value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" spellCheck={false} required />
      </Field>
      <Field label="Client secret">
        <TextInput type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} autoComplete="off" required />
      </Field>
      {save.isError && <Banner tone="warn" title="Key not saved">{save.error.message}</Banner>}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" size="sm" disabled={!clientId.trim() || !clientSecret.trim() || save.isPending}>
          {save.isPending ? "Checking…" : "Save key"}
        </Button>
        {onCancel && <Button type="button" size="sm" onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}
