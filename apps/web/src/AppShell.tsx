import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { AppNav } from "@zeta/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { AddGameSheet } from "./components/AddGameSheet.tsx";
import { FinishedGame } from "./components/FinishedGame.tsx";
import { ImportWatcher } from "./components/ImportWatcher.tsx";
import { LogSessionSheet } from "./components/LogSessionSheet.tsx";
import { type AppActions, AppActionsContext, type LogTarget } from "./lib/actions.tsx";
import { destinationFor, navPaths } from "./lib/nav.ts";

/** Nav (bottom bar on phone, sidebar on desktop) around the current page. */
export function AppShell() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [adding, setAdding] = useState(false);
  // The target outlives `open` so the sheet keeps its contents while it animates closed.
  const [logOpen, setLogOpen] = useState(false);
  const [logTarget, setLogTarget] = useState<LogTarget>({});
  const [finished, setFinished] = useState<{ entryId?: number; open: boolean }>({ open: false });
  const actions = useMemo<AppActions>(
    () => ({
      addGame: () => setAdding(true),
      logSession: (t = {}) => {
        setLogTarget(t);
        setLogOpen(true);
      },
      celebrate: (entryId) => setFinished({ entryId, open: true }),
    }),
    [],
  );
  const main = useRef<HTMLElement>(null);

  // After client navigation, move focus to the new page so screen readers
  // start there. Not on first load, where focus starts at the top.
  const shownPath = useRef(pathname);
  useEffect(() => {
    if (pathname === shownPath.current) return;
    shownPath.current = pathname;
    main.current?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <AppActionsContext value={actions}>
      {/* The sides clear a phone's notch when it's held sideways. */}
      <div className="flex min-h-dvh pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2"
        >
          Skip to content
        </a>
        <AppNav
          active={destinationFor(pathname)}
          renderLink={({ destination, ...props }) => <Link to={navPaths[destination]} {...props} />}
          onAdd={() => setAdding(true)}
        />
        {/* Bottom padding clears the phone nav bar and floating Add button. */}
        <main
          id="main"
          ref={main}
          tabIndex={-1}
          className="min-w-0 flex-1 px-5 pb-[calc(--spacing(40)+env(safe-area-inset-bottom))] pt-6 outline-none md:px-10 md:pb-10 md:pt-10"
        >
          <div className="mx-auto w-full max-w-5xl">
            <Outlet />
          </div>
        </main>
        <ImportWatcher />
        <AddGameSheet open={adding} onOpenChange={setAdding} />
        <LogSessionSheet open={logOpen} onOpenChange={setLogOpen} entryId={logTarget.entryId} session={logTarget.session} />
        <FinishedGame entryId={finished.entryId} open={finished.open} onOpenChange={(open) => setFinished((f) => ({ ...f, open }))} />
      </div>
    </AppActionsContext>
  );
}
