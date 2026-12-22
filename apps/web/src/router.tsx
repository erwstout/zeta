import { type DefaultOptions, MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { ApiError, keys } from "./lib/api.ts";
import {
  createRootRouteWithContext, createRoute, createRouter, lazyRouteComponent, type RouterHistory,
} from "@tanstack/react-router";
import { AppShell } from "./AppShell.tsx";
import { GamePage } from "./routes/GamePage.tsx";
import { HomePage } from "./routes/HomePage.tsx";
import { LibraryPage, validateLibrarySearch } from "./routes/LibraryPage.tsx";
import { LogPage, validateLogSearch } from "./routes/LogPage.tsx";
import { validateDiscoverSearch } from "./lib/discoverFilter.ts";
import { validateStatsSearch } from "./lib/stats.ts";
import { NotFoundPage } from "./routes/NotFoundPage.tsx";
import { SettingsPage } from "./routes/SettingsPage.tsx";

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

// Lazy: Discover is its own screen and pulls in its sheets.
const discoverRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/discover",
  validateSearch: validateDiscoverSearch,
  component: lazyRouteComponent(() => import("./routes/DiscoverPage.tsx"), "DiscoverPage"),
});

// Lazy: its charts are only needed here.
const statsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/stats",
  validateSearch: validateStatsSearch,
  component: lazyRouteComponent(() => import("./routes/StatsPage.tsx"), "StatsPage"),
});

const logRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/log",
  validateSearch: validateLogSearch,
  component: function Log() {
    return <LogPage search={logRoute.useSearch()} />;
  },
});

// Lazy: imports are rare, so their screens load only when opened.
const importRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/import",
  component: lazyRouteComponent(() => import("./routes/ImportPage.tsx"), "ImportPage"),
});

const importJobRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/import/$jobId",
  component: lazyRouteComponent(() => import("./routes/ImportJobPage.tsx"), "ImportJobRoute"),
});

// Lazy: guides are read once in a while.
const guideRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/guides/$slug",
  component: lazyRouteComponent(() => import("./routes/GuidePage.tsx"), "GuideRoute"),
});

const routeTree = rootRoute.addChildren([
  page("/", HomePage),
  libraryRoute,
  gameRoute,
  upNextRoute,
  discoverRoute,
  logRoute,
  statsRoute,
  page("/settings", SettingsPage),
  importRoute,
  importJobRoute,
  guideRoute,
]);

/** App defaults; tests pass overrides (e.g. `{ retry: false }`). */
export function createQueryClient(queries: DefaultOptions["queries"] = {}) {
  // A 401 means the session ended (expired, or signed out elsewhere):
  // re-check login so the app shows the login screen.
  const onError = (err: Error) => {
    if (err instanceof ApiError && err.status === 401) void client.invalidateQueries({ queryKey: keys.auth });
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Never retry a refused session; it won't change on its own.
        retry: (count, err) => !(err instanceof ApiError && err.status === 401) && count < 1,
        ...queries,
      },
    },
  });
  // Lives only here, so it must not expire while I'm on another page.
  client.setQueryDefaults(keys.randomPick, { gcTime: Infinity });
  return client;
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
