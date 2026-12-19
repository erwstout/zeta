import { EmptyState } from "../components/EmptyState.tsx";
import { Page } from "../components/Page.tsx";

export function LibraryPage() {
  return (
    <Page title="Library">
      <EmptyState icon="library" title="Your library is empty">
        Every game you add lands here.
      </EmptyState>
    </Page>
  );
}
