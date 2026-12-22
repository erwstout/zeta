import { ScreenHeader } from "@zeta/ui";
import type { ReactNode } from "react";
import { usePageTitle } from "../lib/usePageTitle.ts";

/** A top-level page: sets the tab title and renders the screen header. */
export function Page({ title, children }: { title: string; children?: ReactNode }) {
  usePageTitle(title);
  return (
    <div className="flex flex-col gap-6">
      <ScreenHeader title={title} />
      {children}
    </div>
  );
}
