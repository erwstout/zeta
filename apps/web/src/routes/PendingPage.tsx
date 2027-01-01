import { EmptyState } from "../components/EmptyState.tsx";
import { Page } from "../components/Page.tsx";

/** Through Home Assistant: shown when a page takes more than a moment to open, so a tap never seems to do nothing (see loadPart). */
export function PendingPage() {
  return (
    <Page title="Loading…">
      <EmptyState icon="home" title="Waiting for Home Assistant">
        <p>It can take a minute to reconnect after your device was asleep. The page opens by itself.</p>
      </EmptyState>
    </Page>
  );
}
