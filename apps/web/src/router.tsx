import { type DefaultOptions, MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { ApiError, keys, retryOnce } from "./lib/api.ts";
import { BASE } from "./lib/base.ts";
import { createPageMotion } from "./lib/pageMotion.ts";
import { createRootRoute, createRoute, createRouter, lazyRouteComponent, type RouterHistory } from "@tanstack/react-router";
import { AppShell } from "./AppShell.tsx";
import { UnreachableError } from "./lib/reach.ts";
import { loadPart } from "./lib/reconnect.ts";
import { pathId } from "./lib/nav.ts";
import { ErrorPage } from "./routes/ErrorPage.tsx";
import { GamePage } from "./routes/GamePage.tsx";
import { HomePage } from "./routes/HomePage.tsx";
import { LibraryPage, validateLibrarySearch } from "./routes/LibraryPage.tsx";
import { LogPage, validateLogSearch } from "./routes/LogPage.tsx";
import { validateDiscoverSearch } from "./lib/discoverFilter.ts";
import { validateStatsSearch } from "./lib/stats.ts";
import { PendingPage } from "./routes/PendingPage.tsx";
import { UnownedGamePage } from "./routes/UnownedGamePage.tsx";
import { NotFoundPage } from "./routes/NotFoundPage.tsx";

const rootRoute = createRootRoute({
  component: AppShell,
  notFoundComponent: NotFoundPage,
});

const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: HomePage });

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
    const id = pathId(gameRoute.useParams().entryId);
    // Key: a fresh page (and form state) per game.
    return id === null ? <NotFoundPage /> : <GamePage key={id} id={id} />;
  },
});

const unownedGameRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/games/$igdbId",
  component: function UnownedGame() {
    const igdbId = pathId(unownedGameRoute.useParams().igdbId);
    return igdbId === null ? <NotFoundPage /> : <UnownedGamePage key={igdbId} igdbId={igdbId} />;
  },
});

// Lazy: drag and drop is only needed here.
const upNextRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/up-next",
  component: lazyRouteComponent(() => loadPart(() => import("./routes/UpNextPage.tsx")), "UpNextPage"),
});

// Lazy: Discover is its own screen and pulls in its sheets.
const discoverRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/discover",
  validateSearch: validateDiscoverSearch,
  component: lazyRouteComponent(() => loadPart(() => import("./routes/DiscoverPage.tsx")), "DiscoverPage"),
});

// Lazy: its charts are only needed here.
const statsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/stats",
  validateSearch: validateStatsSearch,
  component: lazyRouteComponent(() => loadPart(() => import("./routes/StatsPage.tsx")), "StatsPage"),
});

const logRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/log",
  validateSearch: validateLogSearch,
  component: function Log() {
    return <LogPage search={logRoute.useSearch()} />;
  },
});

// Lazy: many forms, opened now and then.
const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings",
  component: lazyRouteComponent(() => loadPart(() => import("./routes/SettingsPage.tsx")), "SettingsPage"),
});

// Lazy: imports are rare, so their screens load only when opened.
const importRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/import",
  component: lazyRouteComponent(() => loadPart(() => import("./routes/ImportPage.tsx")), "ImportPage"),
});

const importJobRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/import/$jobId",
  component: lazyRouteComponent(() => loadPart(() => import("./routes/ImportJobPage.tsx")), "ImportJobRoute"),
});

// Lazy: guides are read once in a while.
const guideRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/guides/$slug",
  component: lazyRouteComponent(() => loadPart(() => import("./routes/GuidePage.tsx")), "GuideRoute"),
});

const routeTree = rootRoute.addChildren([
  homeRoute,
  libraryRoute,
  gameRoute,
  unownedGameRoute,
  upNextRoute,
  discoverRoute,
  logRoute,
  statsRoute,
  settingsRoute,
  importRoute,
  importJobRoute,
  guideRoute,
]);

/** App defaults; tests pass overrides (e.g. `{ retry: false }`). */
export function createQueryClient(queries: DefaultOptions["queries"] = {}) {
  // A 401 means the session ended (expired, or signed out elsewhere):
  // re-check login so the app shows the login screen. Not through Home
  // Assistant (BASE): a 401 is its own there, and checking login gets one too.
  const onError = (err: Error) => {
    if (!BASE && err instanceof ApiError && err.status === 401) void client.invalidateQueries({ queryKey: keys.auth });
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({
      onError: (err) => {
        onError(err);
        // The change may have been saved. Loading now would fail too: only mark everything stale, so it reloads when I come back to it.
        if (err instanceof UnreachableError) void client.invalidateQueries({ refetchType: "none" });
      },
    }),
    defaultOptions: {
      // "always": ZETA is on my own network, which can be up while the browser says it's offline.
      // The default would hold requests back without a word, and a save would just seem to hang.
      queries: {
        staleTime: 30_000,
        retry: retryOnce,
        networkMode: "always",
        // "always" turns this off by default.
        refetchOnReconnect: true,
        ...queries,
      },
      mutations: { networkMode: "always" },
    },
  });
  // These live only here, so they must not expire while I'm on another page.
  client.setQueryDefaults(keys.randomPick, { gcTime: Infinity });
  client.setQueryDefaults(keys.weekendHours, { gcTime: Infinity });
  client.setQueryDefaults(keys.noteDrafts, { gcTime: Infinity });
  return client;
}

export function createAppRouter({ history }: { history?: RouterHistory } = {}) {
  const motion = createPageMotion();
  const router = createRouter({
    routeTree,
    basepath: BASE || "/",
    history,
    defaultErrorComponent: ErrorPage,
    defaultPendingComponent: BASE ? PendingPage : undefined,
    defaultPreload: "intent",
    scrollRestoration: true,
    defaultViewTransition: motion.viewTransition,
  });
  // After the router's own listener, which puts the scroll position back.
  motion.follow(router);
  return router;
}

export type AppRouter = ReturnType<typeof createAppRouter>;

declare module "@tanstack/react-router" {
  interface Register {
    router: AppRouter;
  }
}
