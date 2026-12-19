import { ScreenHeader } from "@zeta/ui";
import { EmptyState } from "../components/EmptyState.tsx";

export function LibraryPage() {
  return (
    <div className="flex flex-col gap-6">
      <ScreenHeader title="Library" />
      <EmptyState icon="library" title="Your library is empty">
        Every game you add lands here.
      </EmptyState>
    </div>
  );
}
