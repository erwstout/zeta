import { EmptyState } from "../components/EmptyState.tsx";
import { Page } from "../components/Page.tsx";

export function HomePage() {
  return (
    <Page title="Home">
      <EmptyState icon="home" title="Nothing playing yet">
        Add a game to start your backlog. What you're playing and what's up next will show here.
      </EmptyState>
    </Page>
  );
}
