import { ScreenHeader } from "@zeta/ui";
import { EmptyState } from "../components/EmptyState.tsx";

export function UpNextPage() {
  return (
    <div className="flex flex-col gap-6">
      <ScreenHeader title="Up next" />
      <EmptyState icon="queue" title="Your queue is empty">
        Line up what you'll play next.
      </EmptyState>
    </div>
  );
}
