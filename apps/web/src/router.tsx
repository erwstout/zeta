import { type DefaultOptions, QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext, createRoute, createRouter, lazyRouteComponent, type RouterHistory,
} from "@tanstack/react-router";
import { AppShell } from "./AppShell.tsx";
import { GamePage } from "./routes/GamePage.tsx";
import { HomePage } from "./routes/HomePage.tsx";
import { LibraryPage, validateLibrarySearch } from "./routes/LibraryPage.tsx";
import { LogPage, validateLogSearch } from "./routes/LogPage.tsx";
import { NotFoundPage } from "./routes/NotFoundPage.tsx";
import { SettingsPage } from "./routes/SettingsPage.tsx";
import { StatsPage } from "./routes/StatsPage.tsx";

export interface RouterContext {
  queryClient: QueryClient;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: AppShell,
  notFoundComponent: NotFoundPage,
});

const page = <TPath extends string>(path: TPath, component: () => React.ReactNode) =>
  createRoute({ getParentRoute: () => rootRoute, path, component });

const libraryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/library",
  validateSearch: validateLibrarySearch,
  component: function Library() {
    return <LibraryPage search={libraryRoute.useSearch()} />;
  },
});

const gameRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/library/$entryId",
  component: function Game() {
    const { entryId } = gameRoute.useParams();
    // Key: a fresh page (and form state) per game.
    return <GamePage key={entryId} id={Number(entryId)} />;
  },
});

// Lazy: drag and drop is only needed here.
const upNextRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/up-next",
  component: lazyRouteComponent(() => import("./routes/UpNextPage.tsx"), "UpNextPage"),
});

const logRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/log",
  validateSearch: validateLogSearch,
  component: function Log() {
    return <LogPage search={logRoute.useSearch()} />;
  },
});

const routeTree = rootRoute.addChildren([
  page("/", HomePage),
  libraryRoute,
  gameRoute,
  upNextRoute,
  logRoute,
  page("/stats", StatsPage),
  page("/settings", SettingsPage),
]);

/** App defaults; tests pass overrides (e.g. `{ retry: false }`). */
export function createQueryClient(queries: DefaultOptions["queries"] = {}) {
  return new QueryClient({
    defaultOptions: { queries: { staleTime: 30_000, retry: 1, ...queries } },
  });
}

export function createAppRouter({ queryClient, history }: RouterContext & { history?: RouterHistory }) {
  return createRouter({
    routeTree,
    context: { queryClient },
    history,
    defaultPreload: "intent",
    scrollRestoration: true,
  });
}

export type AppRouter = ReturnType<typeof createAppRouter>;

declare module "@tanstack/react-router" {
  interface Register {
    router: AppRouter;
  }
}
