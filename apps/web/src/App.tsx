import { QueryClientProvider, type QueryClient, useQuery } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { applyTheme, ThemeProvider, ToastProvider, useTheme, Wordmark } from "@zeta/ui";
import { lazy, type ReactNode, Suspense, useEffect } from "react";
import { authQuery, settingsQuery } from "./lib/api.ts";
import { rememberedTheme, rememberPaint, rememberTheme } from "./lib/rememberedTheme.ts";
import { loadPart } from "./lib/reconnect.ts";
import type { AppRouter } from "./router.tsx";
import { LoginScreen } from "./setup/LoginScreen.tsx";

/** Shown once per server, so it isn't part of the main bundle. */
const Onboarding = lazy(() => loadPart(() => import("./setup/Onboarding.tsx")).then((m) => ({ default: m.Onboarding })));

export interface AppProps {
  router: AppRouter;
  queryClient: QueryClient;
}

/** Providers for the whole app, then login or first-run setup when needed. */
export function App({ router, queryClient }: AppProps) {
  return (
    <QueryClientProvider client={queryClient}>
      <SavedTheme>
        <ToastProvider>
          <PageTheme />
          <Gate router={router} />
        </ToastProvider>
      </SavedTheme>
    </QueryClientProvider>
  );
}

/** The theme from Settings. Until they load, or before login: the one this browser showed last, or ZETA Default. */
function SavedTheme({ children }: { children: ReactNode }) {
  const auth = useQuery(authQuery());
  const settings = useQuery({ ...settingsQuery(), enabled: auth.data?.authenticated !== false && !auth.isPending });
  const loaded = settings.data !== undefined;
  const theme = settings.data?.theme ?? null;
  useEffect(() => {
    if (loaded) rememberTheme(theme);
  }, [loaded, theme]);
  return (
    <ThemeProvider className="min-h-dvh" theme={loaded ? (theme ?? {}) : rememberedTheme()}>
      {children}
    </ThemeProvider>
  );
}

/**
 * Login screen when a password is set and this browser has no session,
 * first-run setup until it is done, then the app. If the server can't be
 * reached the app shows anyway, and its pages say what failed.
 */
function Gate({ router }: { router: AppRouter }) {
  const auth = useQuery(authQuery());
  if (auth.isPending) return <Starting />;
  const s = auth.data;
  if (s?.enabled === true && s.authenticated === false) return <LoginScreen />;
  if (s?.onboarded === false) {
    return (
      <Suspense fallback={<Starting />}>
        <Onboarding loginEnabled={s.enabled} loginLocked={s.locked} viaHomeAssistant={s.homeAssistant} onDone={(to) => void router.navigate({ to })} />
      </Suspense>
    );
  }
  return <RouterProvider router={router} />;
}

/** While the first answer is on its way. Fades in late, so a normal start doesn't flash it. */
const Starting = () => (
  <main className="starting grid min-h-dvh place-items-center" aria-busy>
    <Wordmark />
  </main>
);

/**
 * Puts the theme on <html> and in the browser's theme-color too, so what shows
 * around the app (phone status bar, overscroll, scrollbars) matches it.
 */
function PageTheme() {
  const { theme } = useTheme();
  useEffect(() => {
    applyTheme(theme);
    rememberPaint(theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme.color.bg);
  }, [theme]);
  return null;
}
