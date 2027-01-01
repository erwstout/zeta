import type { PasswordStrength } from "@zeta/shared";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { loadPart } from "./reconnect.ts";

type PasswordModule = typeof import("@zeta/shared/password");

let loading: Promise<PasswordModule> | undefined;
/**
 * The checker and its word lists are a few MB: load them only where a password
 * is set. A failed load is forgotten, so the next call tries again.
 */
export function loadPasswordModule(): Promise<PasswordModule> {
  loading ??= loadPart(() => import("@zeta/shared/password")).catch((err: unknown) => {
    loading = undefined;
    throw err;
  });
  return loading;
}

export type PasswordCheck =
  /**
   * Still loading, or not scored yet for the latest typing. `strength` is the
   * last score (for slightly older text): fine to keep showing, not to trust.
   */
  | { state: "checking"; strength: PasswordStrength | null }
  /** The checker didn't load: the server still checks on save. */
  | { state: "unavailable" }
  | { state: "done"; strength: PasswordStrength };

/** Strength of `password`, scored in this browser only. Empty passwords stay "checking". */
export function usePasswordStrength(password: string): PasswordCheck {
  const deferred = useDeferredValue(password);
  const [mod, setMod] = useState<PasswordModule | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    loadPasswordModule().then(
      (m) => live && setMod(m),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, []);
  const scored = useMemo(() => (mod && deferred ? { for: deferred, strength: mod.checkPassword(deferred) } : null), [mod, deferred]);
  if (failed) return { state: "unavailable" };
  // The deferred value can trail the input by a render: never show (or trust) a score for older text.
  if (!scored || scored.for !== password) return { state: "checking", strength: scored?.strength ?? null };
  return { state: "done", strength: scored.strength };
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
