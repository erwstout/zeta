import { ScreenHeader } from "@zeta/ui";
import { EmptyState } from "../components/EmptyState.tsx";

export function StatsPage() {
  return (
    <div className="flex flex-col gap-6">
      <ScreenHeader title="Stats" />
      <EmptyState icon="stats" title="No stats yet">
        Log a play session and your stats start here.
      </EmptyState>
    </div>
  );
}
