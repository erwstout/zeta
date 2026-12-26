export const vi = {
  fn: <T>(f: T) => f,
  stubGlobal: (n: string, v: unknown) => {
    try {
      (globalThis as Record<string, unknown>)[n] = v;
    } catch {}
  },
};
