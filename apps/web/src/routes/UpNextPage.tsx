import { EmptyState } from "../components/EmptyState.tsx";
import { Page } from "../components/Page.tsx";

export function UpNextPage() {
  return (
    <Page title="Up next">
      <EmptyState icon="queue" title="Your queue is empty">
        Line up what you'll play next.
      </EmptyState>
    </Page>
  );
}
