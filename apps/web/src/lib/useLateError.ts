import { useToast } from "@zeta/ui";
import { useCallback, useEffect, useRef } from "react";

/**
 * For a mutation's own `onError` (not mutate()'s, which is skipped once the
 * component is gone). Forms and sheets show their errors themselves, but a save
 * that fails after I closed them would fail in silence: this says so in a toast.
 */
export function useLateError(what: string) {
  const toast = useToast();
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  return useCallback(
    (err: Error) => {
      if (gone.current) toast({ text: `${what}: ${err.message}` });
    },
    [toast, what],
  );
}
