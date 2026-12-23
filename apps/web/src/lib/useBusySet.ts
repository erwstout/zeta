import { useCallback, useState } from "react";

/** Which items of a list have something running. Several can at once, unlike a mutation's `isPending`. */
export function useBusySet<K>() {
  const [busy, setBusy] = useState<ReadonlySet<K>>(new Set());
  const mark = useCallback(
    (key: K, on: boolean) =>
      setBusy((b) => {
        const next = new Set(b);
        if (on) next.add(key);
        else next.delete(key);
        return next;
      }),
    [],
  );
  return [busy, mark] as const;
}
