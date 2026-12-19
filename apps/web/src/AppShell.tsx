import { Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { AppNav } from "@zeta/ui";
import { useState } from "react";
import { AddGameSheet } from "./components/AddGameSheet.tsx";
import { destinationFor, navPaths } from "./lib/nav.ts";

/** Nav (bottom bar on phone, sidebar on desktop) around the current page. */
export function AppShell() {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [adding, setAdding] = useState(false);

  return (
    <div className="flex min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2"
      >
        Skip to content
      </a>
      <AppNav
        active={destinationFor(pathname) ?? "home"}
        onNavigate={(id) => navigate({ to: navPaths[id] })}
        onAdd={() => setAdding(true)}
      />
      {/* Bottom padding clears the phone nav bar and floating Add button. */}
      <main id="main" tabIndex={-1} className="min-w-0 flex-1 px-5 pb-40 pt-6 outline-none md:px-10 md:pb-10 md:pt-10">
        <div className="mx-auto w-full max-w-5xl">
          <Outlet />
        </div>
      </main>
      <AddGameSheet open={adding} onOpenChange={setAdding} />
    </div>
  );
}
