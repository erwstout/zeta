import { QueryClientProvider, type QueryClient, useQuery } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { ThemeProvider, ToastProvider, useTheme } from "@zeta/ui";
import { type ReactNode, useEffect } from "react";
import { authQuery, settingsQuery } from "./lib/api.ts";
import type { AppRouter } from "./router.tsx";
import { LoginScreen } from "./setup/LoginScreen.tsx";
import { Onboarding } from "./setup/Onboarding.tsx";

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
          <ThemeColorMeta />
          <Gate router={router} />
        </ToastProvider>
      </SavedTheme>
    </QueryClientProvider>
  );
}

/** The theme from Settings (ZETA Default until one is saved, or before login). */
function SavedTheme({ children }: { children: ReactNode }) {
  const auth = useQuery(authQuery());
  const settings = useQuery({ ...settingsQuery(), enabled: auth.data?.authenticated !== false && !auth.isPending });
  return (
    <ThemeProvider className="min-h-dvh" theme={settings.data?.theme ?? {}}>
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
  if (auth.isPending) return null;
  const s = auth.data;
  if (s?.enabled === true && s.authenticated === false) return <LoginScreen />;
  if (s?.onboarded === false) return <Onboarding loginEnabled={s.enabled} onDone={() => void router.navigate({ to: "/library" })} />;
  return <RouterProvider router={router} />;
}

/** Keeps the browser's theme-color (phone status bar) in step with the theme. */
function ThemeColorMeta() {
  const bg = useTheme().theme.color.bg;
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg);
  }, [bg]);
  return null;
}
