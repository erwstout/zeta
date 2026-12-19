import { ScreenHeader } from "@zeta/ui";
import { EmptyState } from "../components/EmptyState.tsx";

export function HomePage() {
  return (
    <div className="flex flex-col gap-6">
      <ScreenHeader title="Home" />
      <EmptyState icon="home" title="Nothing playing yet">
        Add a game to start your backlog. What you're playing and what's up next will show here.
      </EmptyState>
    </div>
  );
}
