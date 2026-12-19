import { EmptyState } from "../components/EmptyState.tsx";
import { Page } from "../components/Page.tsx";

export function StatsPage() {
  return (
    <Page title="Stats">
      <EmptyState icon="stats" title="No stats yet">
        Log a play session and your stats start here.
      </EmptyState>
    </Page>
  );
}
