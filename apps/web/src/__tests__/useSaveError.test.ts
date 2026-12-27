import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { useSaveError } from "../lib/useSaveError.ts";

const idle = { error: null, submittedAt: 0 };
const old = new Error("old");

it("shows an error until something newer is sent", () => {
  const { result, rerender } = renderHook(({ a, b }) => useSaveError(a, b), {
    initialProps: { a: { error: old as Error | null, submittedAt: 1 }, b: idle as { error: Error | null; submittedAt: number } },
  });
  expect(result.current).toBe(old);
  // The other save was sent, and went well: the old error stays gone.
  rerender({ a: { error: old, submittedAt: 1 }, b: { error: null, submittedAt: 2 } });
  expect(result.current).toBeNull();
  const fresh = new Error("fresh");
  rerender({ a: { error: old, submittedAt: 1 }, b: { error: fresh, submittedAt: 3 } });
  expect(result.current).toBe(fresh);
});

it("shows an error that comes in after a newer save was sent", () => {
  const { result, rerender } = renderHook(({ error }: { error: Error | null }) => useSaveError({ error, submittedAt: 1 }, { error: null, submittedAt: 2 }), {
    initialProps: { error: null as Error | null },
  });
  expect(result.current).toBeNull();
  rerender({ error: old });
  expect(result.current).toBe(old);
});
