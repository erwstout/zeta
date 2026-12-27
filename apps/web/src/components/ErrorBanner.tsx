import { Banner } from "@zeta/ui";

/** Why a save failed, or nothing while there's no error. */
export function ErrorBanner({ error, title }: { error: Error | null; title?: string }) {
  return (
    error && (
      <Banner tone="warn" title={title}>
        {error.message}
      </Banner>
    )
  );
}
