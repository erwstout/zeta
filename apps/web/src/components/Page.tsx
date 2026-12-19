import { ScreenHeader } from "@zeta/ui";
import { type ReactNode, useEffect } from "react";

/** A top-level page: sets the tab title and renders the screen header. */
export function Page({ title, children }: { title: string; children?: ReactNode }) {
  useEffect(() => {
    document.title = `${title} · ZETA`;
  }, [title]);
  return (
    <div className="flex flex-col gap-6">
      <ScreenHeader title={title} />
      {children}
    </div>
  );
}
