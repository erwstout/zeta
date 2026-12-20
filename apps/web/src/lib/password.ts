import type { PasswordStrength } from "@zeta/shared";
import { useDeferredValue, useEffect, useMemo, useState } from "react";

type PasswordModule = typeof import("@zeta/shared/password");

let loading: Promise<PasswordModule> | undefined;
/** The checker and its word lists are a few MB: load them only where a password is set. */
export const loadPasswordModule = () => (loading ??= import("@zeta/shared/password"));

/** Strength of `password`, or null while the checker loads (or the field is empty). Runs in this browser only. */
export function usePasswordStrength(password: string): PasswordStrength | null {
  const deferred = useDeferredValue(password);
  const [mod, setMod] = useState<PasswordModule | null>(null);
  useEffect(() => {
    let live = true;
    loadPasswordModule().then((m) => live && setMod(m));
    return () => {
      live = false;
    };
  }, []);
  return useMemo(() => (mod && deferred ? mod.checkPassword(deferred) : null), [mod, deferred]);
}

/** A random passphrase of diceware words, e.g. "ember-violin-dusk-tidal-crisp" (about 64 bits). */
export async function suggestPassphrase(words = 5): Promise<string> {
  const list = (await loadPasswordModule()).passphraseWords;
  return Array.from({ length: words }, () => list[randomIndex(list.length)]).join("-");
}

/** An unbiased random index from the browser's CSPRNG. */
function randomIndex(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf);
  while (buf[0]! >= limit);
  return buf[0]! % n;
}
