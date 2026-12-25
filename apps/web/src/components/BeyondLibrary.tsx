import type { ReactNode } from "react";

/** The part of Discover with games that aren't in my library. Everything I have goes above it. */
export function BeyondLibrary({ children }: { children: ReactNode }) {
  return (
    <section aria-labelledby="beyond-library" className="flex flex-col gap-8 border-t border-line pt-8">
      <div className="flex flex-col gap-1">
        <h2 id="beyond-library" className="font-display text-heading font-extrabold">
          Beyond your library
        </h2>
        <p className="text-small text-muted">Games you don't have yet, but might like.</p>
      </div>
      {children}
    </section>
  );
}
